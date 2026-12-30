import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';

import { useTRPCClient } from '../../../shared/api';
import { useSession } from '../../../entities/user';
import { useAuthModal } from '../../../features/auth';
import {
  SNIPPETS_QUERY_KEY,
  createSnippet,
  updateSnippet,
  toSnippetLanguage,
} from '../../../entities/snippet';
import { type SaveStatus } from '../types';
import {
  MAX_CODE_LENGTH,
  MAX_NAME_LENGTH,
  validateSnippetDraft,
} from './draftValidation';
import { enqueueSave } from './pendingSaves';

// Реэкспорт для вызывающего кода: правила живут в draftValidation.ts.
export { MAX_CODE_LENGTH, MAX_NAME_LENGTH, validateSnippetDraft };

/** Код ошибки tRPC, если он есть. Формат ответа сервера, а не гадание по тексту. */
function trpcErrorCode(error: unknown): string | undefined {
  const data = (error as { data?: { code?: unknown } } | null)?.data;
  return typeof data?.code === 'string' ? data.code : undefined;
}

/**
 * Текст ошибки сохранения и признак «повторять смысла нет».
 *
 * Раньше на любую ошибку показывалось «Проверьте соединение», и это вводило в
 * заблуждение в самом частом случае: сниппет чужой или удалён (NOT_FOUND), либо
 * сессия истекла (UNAUTHORIZED) — соединение при этом работает, а повторные
 * попытки заведомо бесполезны.
 */
function describeSaveError(error: unknown): {
  message: string;
  retryable: boolean;
} {
  switch (trpcErrorCode(error)) {
    case 'UNAUTHORIZED':
      return {
        message: 'Сессия истекла — войдите заново, чтобы сохранить изменения.',
        retryable: false,
      };
    case 'FORBIDDEN':
    case 'NOT_FOUND':
      return {
        message:
          'Этот сниппет вам не принадлежит или был удалён — сохранить его нельзя. Создайте копию.',
        retryable: false,
      };
    case 'BAD_REQUEST':
    case 'PAYLOAD_TOO_LARGE':
      return {
        message:
          'Сервер отклонил сниппет: проверьте имя (до 30 символов) и размер кода.',
        retryable: false,
      };
    default:
      return {
        message:
          'Не удалось сохранить сниппет. Проверьте соединение — попробуем ещё раз автоматически.',
        retryable: true,
      };
  }
}

/** Последние правки не дошли до сервера, а редактор уже закрыт. */
const notifyLostEdits = () => {
  notifications.show({
    message: 'Последние правки сниппета не сохранились.',
    color: 'red',
    autoClose: 8000,
  });
};

/** Хук сохранения сниппета: создаёт новый или обновляет существующий, управляет статусом и автосохранением. */
export default function useSnippetSave(
  snippetId: number | null,
  nameRef: { current: string },
  codeRef: { current: string },
  languageRef: { current: string },
  options: {
    readOnly?: boolean;
    /**
     * Содержимое сниппета snippetId уже в редакторе. Пока оно загружается, в
     * состоянии лежит стартовый код или предыдущий сниппет, и Ctrl+S записал бы
     * его поверх настоящего.
     */
    ready?: boolean;
  } = {},
) {
  const navigate = useNavigate();
  const trpc = useTRPCClient();
  const { user, isGuest } = useSession();
  const auth = useAuthModal();
  const queryClient = useQueryClient();
  const readOnly = options.readOnly ?? false;
  const ready = options.ready ?? true;

  const [slug, setSlug] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('unsaved');

  // --- Сохранение ---------------------------------------------------------
  // TODO(#826): разрешение конфликтов и оффлайн-черновики.
  const savingRef = useRef(false);
  const snippetIdRef = useRef(snippetId);
  snippetIdRef.current = snippetId;

  /**
   * Сниппет создан в этой сессии редактора.
   *
   * После создания хук делает navigate на /editor/:id, страница подгружает
   * сниппет с сервера и инициализирует им своё состояние. Всё, что человек
   * набрал за время запроса, при этом затиралось серверной копией. Флаг говорит
   * странице: состояние уже актуально, повторно его заполнять не нужно.
   */
  const createdHereRef = useRef(false);

  /**
   * Есть правки, которые ещё не отправлены на сервер.
   *
   * Отдельно от saveStatus: тот нужен для подписи, у нового черновика он
   * «не сохранено» с первого кадра, а здесь важно, что человек что-то набрал.
   */
  const dirtyRef = useRef(false);

  /** Редактор на экране. После ухода со страницы управлять ею уже нельзя. */
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * Сохранение, отложенное до входа.
   *
   * Гость нажимает «Сохранить» — открывается регистрация. Раньше на этом всё и
   * заканчивалось: человек регистрировался и возвращался в редактор с
   * несохранённым сниппетом, о чём узнавал, только заметив статус.
   */
  const pendingAfterAuthRef = useRef(false);

  /**
   * Состояние неудачных попыток автосохранения (#875).
   *
   * Автосохранение запускалось по факту «статус = unsaved», а неудачная попытка
   * возвращала ровно этот статус — получался цикл: каждые 1,5 секунды новый
   * запрос и новый тост «Не удалось сохранить». При недоступном сервере это
   * бесконечный поток запросов и заваленный тостами экран.
   *
   * Теперь: пауза между попытками растёт (1,5 → 3 → 6 → 12 с), попыток не
   * больше четырёх, тост показывается один раз на серию, а не на каждую
   * попытку. Правка кода или нажатие «Сохранить» сбрасывают счётчик — значит
   * восстановившийся сервер подхватится с первого же изменения.
   */
  const AUTOSAVE_BASE_DELAY_MS = 1500;
  const AUTOSAVE_MAX_ATTEMPTS = 4;
  const failedAttemptsRef = useRef(0);
  const notifiedRef = useRef(false);
  /**
   * Ошибка, которую повтор не исправит (слишком длинное имя, чужой сниппет).
   * Автосохранение останавливается до следующей правки — иначе редактор раз в
   * полторы секунды отправлял бы запрос, заведомо получая тот же отказ.
   */
  const blockedRef = useRef(false);
  const [autosaveDelay, setAutosaveDelay] = useState(AUTOSAVE_BASE_DELAY_MS);

  /**
   * Перезапуск автосохранения. Одного статуса для этого мало: правка во время
   * запроса или после отказа оставляет его тем же «не сохранено», эффект не
   * срабатывает, и автосохранение молча прекращалось до перезагрузки страницы.
   */
  const [autosaveRun, setAutosaveRun] = useState(0);
  const restartAutosave = useCallback(
    () => setAutosaveRun((run) => run + 1),
    [],
  );

  const resetFailures = useCallback(() => {
    failedAttemptsRef.current = 0;
    notifiedRef.current = false;
    blockedRef.current = false;
    setAutosaveDelay(AUTOSAVE_BASE_DELAY_MS);
  }, []);

  /** Сообщает об ошибке один раз на серию и переводит статус в «не сохранено». */
  const reportFailure = useCallback(
    (message: string, retryable: boolean) => {
      if (!retryable) blockedRef.current = true;
      setSaveStatus('unsaved');
      if (notifiedRef.current) return;
      notifiedRef.current = true;
      notifications.show({
        message,
        color: 'red',
        autoClose: retryable ? 5000 : 8000,
      });
    },
    [],
  );

  /**
   * Сохраняет сниппет (создаёт или обновляет) через API.
   *
   * `manual` — вызов кнопкой «Сохранить». Такой вызов означает «попробуй сейчас»:
   * счётчик неудач сбрасывается, поэтому попытка происходит даже после серии
   * сбоев, и об очередной неудаче пользователю снова сообщают — он ведь только
   * что нажал кнопку и ждёт ответа.
   */
  const saveNow = useCallback(
    async (manual = false) => {
      if (isGuest || !user) {
        // Продолжим сохранение сами, как только появится сессия.
        pendingAfterAuthRef.current = true;
        auth.open('register');
        return;
      }
      // Чужой сниппет доступен только для чтения: сервер всё равно ответит
      // NOT_FOUND, а тост про неудачное сохранение только пугал бы.
      if (readOnly) return;
      if (snippetIdRef.current != null && !ready) return;
      if (savingRef.current) return;
      if (manual) resetFailures();

      const name = nameRef.current;
      const code = codeRef.current;
      const language = toSnippetLanguage(languageRef.current);

      const invalid = validateSnippetDraft(name, code);
      if (invalid) {
        reportFailure(invalid, false);
        return;
      }

      const id = snippetIdRef.current;
      /**
       * Открыт ли всё ещё тот же сниппет. Пока шёл запрос, человек мог уйти со
       * страницы или перейти к другому — ответ не должен менять чужой статус.
       */
      const isStillOpen = () =>
        mountedRef.current && snippetIdRef.current === id;
      const hasChanged = () =>
        nameRef.current !== name || codeRef.current !== code;

      savingRef.current = true;
      dirtyRef.current = false;
      setSaveStatus('saving');
      let stillOpen = true;
      try {
        if (id == null) {
          const created = await createSnippet(trpc, {
            name: name.trim(),
            code,
            language,
            // Черновик из редактора без модалки: самый закрытый уровень.
            // Видимость меняется кнопкой «Поделиться».
            visibility: 'private',
          });
          // Запоминаем до navigate: он сменит id, и открытым считался бы уже
          // другой сниппет.
          stillOpen = isStillOpen();
          if (stillOpen) {
            createdHereRef.current = true;
            setSlug(created.slug);
            navigate(`/editor/${created.id}`, { replace: true });
          } else if (!mountedRef.current && hasChanged()) {
            // Ушли, пока черновик создавался: дописываем набранное за это
            // время. Переходить в редактор нельзя — человек уже на другой
            // странице.
            const latest = { name: nameRef.current, code: codeRef.current };
            if (!validateSnippetDraft(latest.name, latest.code)) {
              await enqueueSave(created.id, () =>
                updateSnippet(trpc, {
                  id: created.id,
                  name: latest.name.trim(),
                  code: latest.code,
                  language,
                }),
              );
            }
          }
        } else {
          await enqueueSave(id, () =>
            updateSnippet(trpc, { id, name: name.trim(), code, language }),
          );
          stillOpen = isStillOpen();
        }
        // Список «Мои сниппеты» живёт в кеше минуту и показывал бы старые
        // имя и дату.
        void queryClient.invalidateQueries({ queryKey: SNIPPETS_QUERY_KEY });
        if (!stillOpen) return;
        resetFailures();
        /**
         * Статус «сохранено» — только если с момента отправки ничего не
         * изменилось. Пока сравнения не было, набранное во время запроса
         * помечалось сохранённым: редактор показывал зелёный статус, автосейв
         * не запускался, и последние правки терялись при закрытии вкладки.
         */
        const changedWhileSaving = hasChanged();
        dirtyRef.current = changedWhileSaving;
        setSaveStatus(changedWhileSaving ? 'unsaved' : 'saved');
      } catch (error) {
        const { message, retryable } = describeSaveError(error);
        if (!isStillOpen()) {
          notifyLostEdits();
          return;
        }
        dirtyRef.current = true;
        failedAttemptsRef.current += 1;
        // Пауза удваивается: сервер, который лежит, не нужно опрашивать каждые
        // 1,5 секунды.
        setAutosaveDelay(
          AUTOSAVE_BASE_DELAY_MS * 2 ** (failedAttemptsRef.current - 1),
        );
        reportFailure(message, retryable);
      } finally {
        savingRef.current = false;
        restartAutosave();
      }
    },
    [
      isGuest,
      user,
      auth,
      trpc,
      navigate,
      nameRef,
      codeRef,
      languageRef,
      readOnly,
      ready,
      queryClient,
      resetFailures,
      reportFailure,
      restartAutosave,
    ],
  );

  /**
   * Автосохранение сохранённого сниппета. Пауза растёт после каждой неудачи,
   * а после AUTOSAVE_MAX_ATTEMPTS попыток автосохранение останавливается: дальше
   * либо пользователь правит код (сброс счётчика), либо нажимает «Сохранить».
   */
  useEffect(() => {
    if (saveStatus !== 'unsaved') return;
    if (isGuest || snippetId == null || readOnly || !ready) return;
    if (blockedRef.current) return;
    if (failedAttemptsRef.current >= AUTOSAVE_MAX_ATTEMPTS) return;

    const timer = setTimeout(() => {
      void saveNow();
    }, autosaveDelay);
    return () => clearTimeout(timer);
  }, [
    saveStatus,
    autosaveDelay,
    autosaveRun,
    nameRef,
    codeRef,
    languageRef,
    isGuest,
    snippetId,
    readOnly,
    ready,
    saveNow,
  ]);

  /**
   * Уход из редактора: отправляем то, что не успело автосохранение.
   *
   * Раньше таймер просто снимался, и правки последних полутора секунд
   * пропадали, хотя подпись обещала, что сниппет сохраняется сам.
   *
   * Очистка срабатывает и при переходе к другому сниппету без размонтирования:
   * в refs к этому моменту всё ещё лежит содержимое прежнего.
   */
  const isGuestRef = useRef(isGuest);
  isGuestRef.current = isGuest;

  useEffect(
    () => () => {
      if (snippetId == null || !dirtyRef.current) return;
      dirtyRef.current = false;
      // Гостю сервер откажет, а об истёкшей сессии он уже знает.
      if (isGuestRef.current) return;

      const name = nameRef.current;
      const code = codeRef.current;
      if (validateSnippetDraft(name, code)) {
        notifyLostEdits();
        return;
      }

      enqueueSave(snippetId, () =>
        updateSnippet(trpc, {
          id: snippetId,
          name: name.trim(),
          code,
          language: toSnippetLanguage(languageRef.current),
        }),
      ).then(
        () => queryClient.invalidateQueries({ queryKey: SNIPPETS_QUERY_KEY }),
        notifyLostEdits,
      );
    },
    [snippetId, trpc, queryClient, nameRef, codeRef, languageRef],
  );

  /**
   * Закрытие вкладки: запрос, начатый в этот момент, браузер вправе оборвать,
   * поэтому просим подтверждения. Пока человек читает вопрос, сохранение
   * обычно успевает уйти.
   *
   * Новый черновик сюда не входит: у него нет id, и вопрос задавался бы каждому
   * гостю, который просто попробовал запустить код (#826).
   */
  useEffect(() => {
    if (snippetId == null || isGuest || readOnly) return undefined;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current && !savingRef.current) return;
      event.preventDefault();
      void saveNow();
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [snippetId, isGuest, readOnly, saveNow]);

  /**
   * Появилась сессия, а сохранение ждало входа — доводим начатое до конца.
   * Иначе результат регистрации, начатой кнопкой «Сохранить», — несохранённый
   * сниппет.
   */
  useEffect(() => {
    if (!pendingAfterAuthRef.current) return;
    if (isGuest || !user) return;
    pendingAfterAuthRef.current = false;
    void saveNow(true);
  }, [isGuest, user, saveNow]);

  /**
   * Помечает сниппет как несохранённый — запускает автосохранение.
   * Правка означает новую попытку: счётчик неудач и пауза сбрасываются, иначе
   * после серии сбоев редактор перестал бы сохранять до перезагрузки страницы.
   */
  const markDirty = useCallback(() => {
    // Чужой сниппет не правится, но Monaco сообщает и о программной замене текста.
    if (!readOnly) dirtyRef.current = true;
    if (blockedRef.current || failedAttemptsRef.current > 0) restartAutosave();
    resetFailures();
    setSaveStatus('unsaved');
  }, [readOnly, resetFailures, restartAutosave]);

  /** Обёртка для кнопки «Сохранить»: явное действие пользователя. */
  const saveManually = useCallback(() => {
    void saveNow(true);
  }, [saveNow]);

  return {
    saveNow,
    saveManually,
    markDirty,
    saveStatus,
    setSaveStatus,
    slug,
    setSlug,
    snippetIdRef,
    createdHereRef,
  };
}
