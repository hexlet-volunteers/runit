import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SessionContextValue } from '../../entities/user';

/**
 * Кеш запросов не переходит к следующему пользователю.
 *
 * Список «мои сниппеты» лежит под общим ключом, без id владельца. После выхода
 * он оставался в памяти вкладки, и следующий вошедший видел чужие сниппеты,
 * включая приватные.
 */

const mocks = vi.hoisted(() => ({
  client: {
    auth: {
      me: { query: vi.fn() },
      login: { mutate: vi.fn() },
      logout: { mutate: vi.fn() },
      csrfToken: { query: vi.fn() },
    },
  },
}));

vi.mock('../../shared/api', () => ({
  useTRPCClient: () => mocks.client,
  setCsrfToken: () => {},
  SESSION_EXPIRED_EVENT: 'session-expired',
}));

const { SessionProvider } = await import('./SessionProvider');
const { SNIPPETS_QUERY_KEY } = await import('../../entities/snippet');
const { useSession } = await import('../../entities/user');

const userOf = (email: string) => ({
  id: email === 'anna' ? 1 : 2,
  username: email,
  email,
});

let queryClient: QueryClient;
let session: SessionContextValue;

function Probe() {
  session = useSession();
  return null;
}

const cached = () => queryClient.getQueryData(SNIPPETS_QUERY_KEY);
const login = (email: string) => act(() => session.login(email, 'password'));

beforeEach(async () => {
  const { auth } = mocks.client;
  auth.me.query.mockRejectedValue(new Error('UNAUTHORIZED'));
  auth.csrfToken.query.mockResolvedValue({ csrfToken: 'token' });
  auth.logout.mutate.mockResolvedValue({});
  auth.login.mutate.mockImplementation(async ({ email }) => ({
    user: userOf(email),
    csrfToken: 'token',
  }));

  queryClient = new QueryClient();
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <Probe />
        </SessionProvider>
      </QueryClientProvider>,
    );
  });

  await login('anna');
  queryClient.setQueryData(SNIPPETS_QUERY_KEY, ['приватный сниппет Анны']);
});

describe('кеш при смене пользователя', () => {
  test('выход очищает кеш', async () => {
    await act(() => session.logout());

    expect(session.user).toBeNull();
    expect(cached()).toBeUndefined();
  });

  test('очищает, даже если запрос выхода не дошёл', async () => {
    mocks.client.auth.logout.mutate.mockRejectedValue(new Error('network'));
    await act(() => session.logout().catch(() => {}));

    expect(cached()).toBeUndefined();
  });

  test('после истёкшей сессии другой пользователь не видит прежний кеш', async () => {
    act(() => {
      window.dispatchEvent(new Event('session-expired'));
    });
    expect(session.user).toBeNull();

    await login('boris');
    expect(cached()).toBeUndefined();
  });

  test('тот же пользователь после истёкшей сессии ничего не теряет', async () => {
    act(() => {
      window.dispatchEvent(new Event('session-expired'));
    });

    await login('anna');
    expect(cached()).toEqual(['приватный сниппет Анны']);
  });
});
