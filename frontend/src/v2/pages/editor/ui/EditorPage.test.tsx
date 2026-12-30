import { useEffect, useSyncExternalStore } from 'react';
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * Правки в редакторе не теряются.
 *
 * Проверяется то, что обещает подпись «сохраняется автоматически»: набранное
 * доходит до сервера при любом порядке событий — медленный запрос, уход со
 * страницы, возврат в тот же сниппет, истёкшая сессия. Каждый сценарий ниже
 * раньше заканчивался потерянным кодом.
 */

type Saved = { id: number; name: string; code: string };

const mocks = vi.hoisted(() => ({
  client: {} as Record<string, unknown>,
  useSession: (() => ({})) as () => unknown,
  editorMounts: 0,
}));

vi.mock('../../../shared/api', () => ({
  useTRPCClient: () => mocks.client,
  setCsrfToken: () => {},
  SESSION_EXPIRED_EVENT: 'session-expired',
}));

vi.mock('../../../entities/user/model/session', async (original) => ({
  ...(await original<object>()),
  useSession: () => mocks.useSession(),
}));

vi.mock('@monaco-editor/react', () => ({
  default: function FakeMonaco(props: {
    value: string;
    onChange: (value: string) => void;
  }) {
    useEffect(() => {
      mocks.editorMounts += 1;
    }, []);
    return (
      <textarea
        data-testid="code"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    );
  },
}));

const { default: EditorPage } = await import('..');
const { AuthModalProvider } = await import(
  '../../../app/providers/AuthModalProvider'
);

const USER = { id: 1, username: 'owner', email: 'owner@example.com' };

let isGuest = false;
const sessionListeners = new Set<() => void>();
const setGuest = (value: boolean) => {
  isGuest = value;
  sessionListeners.forEach((listener) => listener());
};
function useSessionMock() {
  const guest = useSyncExternalStore(
    (listener) => {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    () => isGuest,
  );
  return { user: guest ? null : USER, isGuest: guest };
}
mocks.useSession = useSessionMock;

const later = <T,>(ms: number, run: () => T) =>
  new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(run());
      } catch (error) {
        reject(error);
      }
    }, ms);
  });

let server: Record<number, Saved & Record<string, unknown>>;
let saveMs: number;
let snippetHidden: boolean;
let updateSnippet: ReturnType<typeof vi.fn>;
let createSnippet: ReturnType<typeof vi.fn>;

const snippet = (id: number, code: string) => ({
  id,
  name: `snippet-${id}`,
  slug: `slug-${id}`,
  code,
  language: 'javascript',
  userId: USER.id,
  visibility: 'private',
  shortCode: `code-${id}`,
});

beforeEach(() => {
  vi.useFakeTimers();
  isGuest = false;
  saveMs = 100;
  snippetHidden = false;
  mocks.editorMounts = 0;
  server = { 5: snippet(5, 'OLD'), 6: snippet(6, 'SIX') };

  updateSnippet = vi.fn((params: Saved) =>
    later(saveMs, () => Object.assign(server[params.id], params)),
  );
  createSnippet = vi.fn((params: Omit<Saved, 'id'>) =>
    later(saveMs, () => {
      server[9] = { ...snippet(9, ''), ...params };
      return server[9];
    }),
  );

  Object.assign(mocks.client, {
    runner: {
      status: {
        query: async () => ({ languages: [], available: true, message: null }),
      },
    },
    users: { getUserById: { query: async () => USER } },
    snippets: {
      generateSnippetName: { query: async () => ({ name: 'draft' }) },
      getSnippetById: {
        query: (id: number) =>
          later(50, () => {
            if (snippetHidden) throw new Error('NOT_FOUND');
            return { ...server[id] };
          }),
      },
      getSnippetByShortCode: {
        query: (code: string) =>
          later(50, () => {
            const found = Object.values(server).find(
              (item) =>
                item.shortCode === code && item.visibility !== 'private',
            );
            if (!found) throw new Error('NOT_FOUND');
            return { ...found };
          }),
      },
      updateSnippet: { mutate: updateSnippet },
      createSnippet: { mutate: createSnippet },
    },
  });
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

/**
 * Время идёт шагами: внутри одного act React откладывает эффекты до конца, и
 * таймер автосохранения, поставленный по ходу ожидания, не сработал бы.
 */
const STEP_MS = 100;
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += STEP_MS) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(STEP_MS, ms - passed));
    });
  }
};

const open = async (path: string) => {
  render(
    <MantineProvider>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { staleTime: 60_000 } },
          })
        }
      >
        <MemoryRouter initialEntries={[path]}>
          <AuthModalProvider>
            <Link to="/other">уйти</Link>
            <Link to="/editor/5">пятый</Link>
            <Link to="/editor/6">шестой</Link>
            <Routes>
              <Route path="/other" element={<p>другая страница</p>} />
              <Route path="/editor" element={<EditorPage />} />
              <Route path="/editor/:id" element={<EditorPage />} />
            </Routes>
          </AuthModalProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
  await wait(200);
};

const editor = () => screen.getByTestId('code') as HTMLTextAreaElement;
const type = (value: string) =>
  fireEvent.change(editor(), { target: { value } });
const click = (text: string) =>
  act(async () => {
    fireEvent.click(screen.getByText(text));
  });

describe('возврат в сниппет', () => {
  test('показывает последний сохранённый код, а не копию из кеша', async () => {
    await open('/editor/5');
    type('NEW');
    await wait(2_000);

    await click('уйти');
    await wait(30_000);
    await click('пятый');
    await wait(500);

    expect(editor().value).toBe('NEW');

    type('NEW+');
    await wait(2_000);
    expect(server[5].code).toBe('NEW+');
  });

  test('дожидается сохранения, которое ушло при закрытии', async () => {
    saveMs = 3_000;
    await open('/editor/5');
    type('NEW');

    await click('уйти');
    await click('пятый');
    await wait(500);
    // Старый код показывать нельзя: первая же правка записала бы его.
    expect(screen.queryByTestId('code')).toBeNull();

    await wait(5_000);
    expect(editor().value).toBe('NEW');
  });
});

describe('автосохранение', () => {
  test('оживает после того, как имя стёрли и ввели заново', async () => {
    await open('/editor/5');
    const name = screen.getByLabelText('Имя сниппета');

    fireEvent.change(name, { target: { value: '' } });
    await wait(2_000);
    fireEvent.change(name, { target: { value: 'renamed' } });
    await wait(2_000);

    expect(server[5].name).toBe('renamed');
  });

  test('дописывает набранное за время медленного запроса', async () => {
    saveMs = 3_000;
    await open('/editor/5');

    type('A1');
    await wait(1_600);
    type('A2');
    await wait(10_000);

    expect(server[5].code).toBe('A2');
  });

  test('без новых правок лишних запросов не шлёт', async () => {
    await open('/editor/5');
    type('NEW');
    await wait(60_000);

    expect(updateSnippet).toHaveBeenCalledTimes(1);
  });

  test('при недоступном сервере попытки заканчиваются, а правка их возобновляет', async () => {
    await open('/editor/5');
    updateSnippet.mockImplementation(() =>
      later(100, () => {
        throw new Error('network');
      }),
    );
    type('A1');
    await wait(600_000);
    const attempts = updateSnippet.mock.calls.length;
    expect(attempts).toBeLessThan(10);

    updateSnippet.mockImplementation((params: Saved) =>
      later(100, () => Object.assign(server[params.id], params)),
    );
    type('A2');
    await wait(3_000);
    expect(server[5].code).toBe('A2');
  });
});

describe('уход из редактора', () => {
  test('сразу после правки сохраняет её', async () => {
    await open('/editor/5');
    type('LAST');
    await click('уйти');
    await wait(500);

    expect(server[5].code).toBe('LAST');
  });

  test('во время сохранения дописывает последнюю версию', async () => {
    saveMs = 3_000;
    await open('/editor/5');
    type('A1');
    await wait(1_600);
    type('A2');
    await click('уйти');
    await wait(10_000);

    expect(server[5].code).toBe('A2');
  });

  test('без правок ничего не отправляет', async () => {
    await open('/editor/5');
    await click('уйти');
    await wait(500);

    expect(updateSnippet).not.toHaveBeenCalled();
  });

  test('в другой сниппет не переносит код предыдущего', async () => {
    await open('/editor/5');
    type('FIVE');
    await click('шестой');
    await wait(5_000);

    expect(server[5].code).toBe('FIVE');
    expect(server[6].code).toBe('SIX');
    expect(editor().value).toBe('SIX');
  });

  test('закрытие вкладки с несохранённым просит подтверждения', async () => {
    await open('/editor/5');
    const closeTab = () => {
      const event = new Event('beforeunload', { cancelable: true });
      act(() => {
        window.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };

    expect(closeTab()).toBe(false);
    type('NEW');
    expect(closeTab()).toBe(true);
    await wait(500);
    expect(server[5].code).toBe('NEW');
    expect(closeTab()).toBe(false);
  });
});

describe('открытый редактор', () => {
  test('не заменяется на «не найден», когда вкладка снова в фокусе', async () => {
    await open('/editor/5');
    type('EDIT');
    snippetHidden = true;
    await wait(16 * 60_000);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await wait(500);

    expect(screen.queryByText('Сниппет не найден')).toBeNull();
    expect(editor().value).toBe('EDIT');
  });

  test('недоступный сниппет по-прежнему показывает «не найден»', async () => {
    snippetHidden = true;
    await open('/editor/5');

    expect(screen.getByText('Сниппет не найден')).toBeInTheDocument();
  });

  test('первое сохранение черновика не пересоздаёт Monaco и не теряет ввод', async () => {
    saveMs = 1_000;
    await open('/editor');
    type('D1');
    await click('Сохранить');
    await wait(500);
    type('D2');
    await wait(5_000);

    expect(mocks.editorMounts).toBe(1);
    expect(editor().value).toBe('D2');
    expect(createSnippet).toHaveBeenCalledTimes(1);
    expect(server[9].code).toBe('D2');
  });

  test('гость после входа получает сохранённый черновик', async () => {
    setGuest(true);
    await open('/editor');
    type('GUEST');
    await click('Сохранить');
    await wait(500);
    expect(createSnippet).not.toHaveBeenCalled();

    await act(async () => setGuest(false));
    await wait(3_000);
    expect(createSnippet).toHaveBeenCalledTimes(1);
    expect(server[9].code).toBe('GUEST');
    expect(editor().value).toBe('GUEST');
  });
});

describe('чужой сниппет «по ссылке»', () => {
  const STRANGER_ID = 77;

  beforeEach(() => {
    // По id сервер такой сниппет постороннему не отдаёт.
    snippetHidden = true;
    Object.assign(server[5], { userId: STRANGER_ID, visibility: 'link' });
  });

  test('открывается по короткому коду, только для чтения', async () => {
    await open('/editor/5?code=code-5');

    expect(editor().value).toBe('OLD');
    expect(screen.getByText('Создать свою копию')).toBeInTheDocument();

    type('CHANGED');
    await click('уйти');
    await wait(3_000);
    expect(updateSnippet).not.toHaveBeenCalled();
  });

  test('без кода не открывается', async () => {
    await open('/editor/5');
    expect(screen.getByText('Сниппет не найден')).toBeInTheDocument();
  });

  test('код от другого сниппета доступа не даёт', async () => {
    Object.assign(server[6], { userId: STRANGER_ID, visibility: 'link' });
    await open('/editor/5?code=code-6');
    expect(screen.getByText('Сниппет не найден')).toBeInTheDocument();
  });

  test('после закрытия доступа ссылка перестаёт работать', async () => {
    server[5].visibility = 'private';
    await open('/editor/5?code=code-5');
    expect(screen.getByText('Сниппет не найден')).toBeInTheDocument();
  });
});
