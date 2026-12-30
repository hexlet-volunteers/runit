import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import {
  SESSION_EXPIRED_EVENT,
  setCsrfToken,
  useTRPCClient,
} from '../../shared/api';
import { CONSENT_VERSION } from '../../pages/legal/content';
import {
  SessionContext,
  fetchCsrfToken,
  login as loginRequest,
  logout as logoutRequest,
  me as meRequest,
  register as registerRequest,
} from '../../entities/user';
import type { SessionUser } from '../../entities/user';

/**
 * Сессия на основе httpOnly-cookie (#639, #898).
 *
 * Раньше здесь была мок-сессия: login не проверял пароль вообще (искал
 * пользователя по email), а «сессия» лежала в localStorage — то есть любой мог
 * войти под любым аккаунтом, зная только адрес почты, и подделать её правкой
 * localStorage.
 *
 * Теперь состояние входа целиком на сервере: cookie с JWT недоступны из JS, а
 * восстановление сессии — это запрос auth.me при старте приложения. В памяти
 * держим только отображаемые поля пользователя.
 */

export function SessionProvider({ children }: { children: ReactNode }) {
  const trpc = useTRPCClient();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SessionUser | null>(null);
  /**
   * До ответа auth.me неизвестно, вошёл ли пользователь. Страницы, закрытые от
   * гостей, обязаны дождаться этого флага: иначе перезагрузка /dashboard
   * выбрасывала бы вошедшего на лендинг, потому что в первом кадре user ещё null.
   */
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    meRequest(trpc)
      .then((result) => {
        if (cancelled) return;
        setUser(result.user);

        /**
         * Токен, выданный при входе, не переживает перезагрузку страницы —
         * берём новый для восстановленной сессии, иначе первая же мутация
         * упрётся в проверку CSRF.
         *
         * Отдельная цепочка, а не await внутри этого then: иначе сбой запроса
         * токена попадал бы в общий catch и сбрасывал пользователя в гостя —
         * то есть временная ошибка сети выглядела бы как разлогин.
         */
        fetchCsrfToken(trpc)
          .then((token) => {
            if (!cancelled) setCsrfToken(token);
          })
          .catch(() => {
            // Мутации ответят 403, пользователь увидит ошибку и повторит —
            // это лучше, чем выкинуть его из аккаунта.
          });
      })
      .catch(() => {
        // UNAUTHORIZED — обычное состояние гостя, не ошибка.
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [trpc]);

  /**
   * Сессию продлить не удалось — переводим интерфейс в состояние гостя.
   *
   * Слой fetch умеет продлевать access-токен по refresh-у, но когда и refresh
   * недействителен (истёк, отозван, разлогин в другой вкладке), состояние в
   * памяти оставалось «вошедшим»: аватар в шапке, «Мои сниппеты» в меню, а
   * каждый запрос — 401. Человек видел ошибки и не понимал, что нужно войти.
   */
  const userRef = useRef<SessionUser | null>(null);
  userRef.current = user;

  /**
   * Кеш запросов принадлежит тому, кто его загрузил: ключи вроде «мои сниппеты»
   * не содержат id пользователя. Без очистки следующий вошедший в той же вкладке
   * видел чужой список, включая приватные сниппеты.
   *
   * Истёкшая сессия кеш не чистит: человек, скорее всего, войдёт обратно под
   * собой, и страница не должна терять то, что он на ней делал. Поэтому здесь
   * сравнение с последним вошедшим, а не с текущим.
   */
  const lastUserIdRef = useRef<number | null>(null);
  if (user) lastUserIdRef.current = user.id;

  const signIn = useCallback(
    (nextUser: SessionUser, csrfToken: string) => {
      const lastUserId = lastUserIdRef.current;
      if (lastUserId != null && lastUserId !== nextUser.id) queryClient.clear();
      setCsrfToken(csrfToken);
      setUser(nextUser);
      return nextUser;
    },
    [queryClient],
  );

  useEffect(() => {
    const onExpired = () => {
      // Гость и так гость: сообщать ему о «истёкшей сессии» незачем.
      if (!userRef.current) return;
      setCsrfToken(null);
      setUser(null);
      notifications.show({
        message: 'Сессия истекла — войдите заново.',
        color: 'yellow',
      });
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await loginRequest(trpc, email, password);
      return signIn(result.user, result.csrfToken);
    },
    [trpc, signIn],
  );

  const register = useCallback(
    async (username: string, email: string, password: string) => {
      const result = await registerRequest(trpc, {
        username,
        email,
        password,
        // Версия документа, который пользователь видел, отмечая согласие.
        // Берётся из самого документа, а не задаётся здесь: иначе при правке
        // текста версия осталась бы прежней (#866).
        consentVersion: CONSENT_VERSION,
      });
      return signIn(result.user, result.csrfToken);
    },
    [trpc, signIn],
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest(trpc);
    } finally {
      // Локальное состояние чистим даже если запрос не дошёл: иначе интерфейс
      // остаётся «вошедшим», хотя пользователь нажал «Выйти».
      setCsrfToken(null);
      setUser(null);
      queryClient.clear();
    }
  }, [trpc, queryClient]);

  const value = useMemo(
    () => ({ user, isGuest: !user, isLoading, login, register, logout }),
    [user, isLoading, login, register, logout],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}
