/**
 * Полный цикл авторизации по HTTP (#639).
 *
 * В отличие от authorization.test.ts, где контекст подставляется напрямую,
 * здесь поднимается настоящее приложение и запросы идут через inject(): только
 * так проверяются cookie, CSRF-хук и миграции.
 *
 * Тест появился после конкретной осечки: регистрация падала с «no such table:
 * password_history», потому что миграции в drizzle/ отставали от схемы. Ни один
 * тест не проходил регистрацию целиком, и в проверках по правам доступа это
 * никак не проявлялось — они не доходили до записи в новые таблицы.
 */

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createTestDatabase,
  dropTestDatabase,
} from '../../src/db/testDatabase.ts';

// Своя база под файл — см. пояснение в db/testDatabase.ts.
const TEST_DATABASE = 'runit_test_authflow';
process.env.DATABASE_URL = await createTestDatabase(TEST_DATABASE);
// Лимит на auth рассчитан на человека (10/мин), а тест делает больше запросов
// подряд с одного адреса. Проверяется цикл авторизации, а не лимитер — его
// покрывают отдельные проверки.
process.env.RATE_LIMIT_AUTH = '500';
// Раннеру в этом тесте делать нечего, а уборка осиротевших контейнеров зовёт
// docker в фоне.
process.env.RUNNER_ENABLED = 'false';

const { default: getApp } = await import('../../src/index.ts');
const { closeDbConnection } = await import('../../src/db/connection.ts');

const { CURRENT_CONSENT_VERSION } = await import('../../src/auth/consent.ts');

const CREDENTIALS = {
  username: 'flowuser',
  email: 'flow@example.com',
  password: 'Str0ng-flow!',
  consentVersion: CURRENT_CONSENT_VERSION,
};

const NEW_PASSWORD = 'Even-str0nger!';

let app: Awaited<ReturnType<typeof getApp>>;

/** Собирает cookie из Set-Cookie в вид, пригодный для заголовка запроса. */
const jar = new Map<string, string>();

const rememberCookies = (response: {
  cookies: Array<Record<string, unknown>>;
}) => {
  for (const cookie of response.cookies) {
    const name = String(cookie.name);
    const value = String(cookie.value);
    if (value === '') {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
};

const cookieHeader = (): string =>
  [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');

beforeAll(async () => {
  app = await getApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await closeDbConnection();
  await dropTestDatabase(TEST_DATABASE);
});

describe('регистрация, вход и сессия', () => {
  let csrfToken = '';

  test('регистрация создаёт пользователя и выдаёт cookie сессии', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.register',
      payload: CREDENTIALS,
    });

    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.result.data.user.username).toBe(CREDENTIALS.username);
    // Ни пароля, ни хеша, ни recoverHash в ответе быть не должно (#793).
    expect(body.result.data.user).not.toHaveProperty('password');
    expect(body.result.data.user).not.toHaveProperty('recoverHash');

    const names = response.cookies.map((cookie) => String(cookie.name));
    expect(names).toContain('accessToken');
    expect(names).toContain('refreshToken');

    // Сессионные cookie обязаны быть httpOnly, иначе их читает любой скрипт.
    for (const cookie of response.cookies) {
      if (cookie.name === 'accessToken' || cookie.name === 'refreshToken') {
        expect(cookie.httpOnly).toBe(true);
      }
    }

    rememberCookies(response);
    csrfToken = body.result.data.csrfToken;
    expect(typeof csrfToken).toBe('string');
  });

  test('auth.me восстанавливает пользователя по cookie', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/trpc/auth.me',
      headers: { cookie: cookieHeader() },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().result.data.user.email).toBe(CREDENTIALS.email);
  });

  /**
   * Продление сессии (#628). Access-токен живёт 15 минут, refresh — 30 дней:
   * без работающего продления пользователь выглядел бы разлогиненным через
   * четверть часа, хотя его сессия действительна ещё месяц.
   *
   * Ротация обязательна: использованный refresh-токен должен переставать
   * работать, иначе перехваченный токен годится месяц независимо от того,
   * что настоящий владелец продолжает пользоваться сервисом.
   */
  test('refresh выдаёт новую сессию и отзывает использованный токен', async () => {
    const usedRefreshToken = jar.get('refreshToken');
    expect(usedRefreshToken).toBeDefined();

    const refreshed = await app.inject({
      method: 'POST',
      url: '/trpc/auth.refresh',
      headers: {
        cookie: cookieHeader(),
        'content-type': 'application/json',
      },
      payload: {},
    });

    expect(refreshed.statusCode).toBe(200);
    expect(typeof refreshed.json().result.data.csrfToken).toBe('string');

    const names = refreshed.cookies.map((cookie) => String(cookie.name));
    expect(names).toContain('accessToken');
    expect(names).toContain('refreshToken');

    // Повторное использование того же токена — отказ.
    const reused = await app.inject({
      method: 'POST',
      url: '/trpc/auth.refresh',
      headers: {
        cookie: `refreshToken=${usedRefreshToken}`,
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(reused.json().error.data.code).toBe('UNAUTHORIZED');

    rememberCookies(refreshed);
    csrfToken = refreshed.json().result.data.csrfToken;
  });

  test('гость не может продлить сессию', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.refresh',
      headers: { 'content-type': 'application/json' },
      payload: {},
    });

    expect(response.json().error.data.code).toBe('UNAUTHORIZED');
  });

  test('мутация без CSRF-токена отклоняется', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/snippets.createSnippet',
      headers: { cookie: cookieHeader() },
      payload: { name: 'no-csrf', code: 'x', language: 'javascript' },
    });

    expect(response.statusCode).toBe(403);
  });

  /**
   * Исключения из проверки CSRF определялись по началу адреса, и мутация за
   * auth.login в пакетном запросе проходила без токена.
   */
  test.each([
    '/trpc/auth.login,snippets.createSnippet?batch=1',
    '/trpc/auth.login,snippets.createSnippet',
    '/TRPC/snippets.createSnippet',
  ])('без CSRF-токена не проходит и %s', async (url) => {
    const snippet = { name: 'bypass', code: 'x', language: 'javascript' };
    const response = await app.inject({
      method: 'POST',
      url,
      headers: { cookie: cookieHeader() },
      payload: url.includes('batch') ? { 0: {}, 1: snippet } : snippet,
    });

    expect(response.statusCode).toBe(403);
  });

  test('мутация с CSRF-токеном проходит и присваивает владельца по сессии', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/snippets.createSnippet',
      headers: { cookie: cookieHeader(), 'csrf-token': csrfToken },
      payload: { name: 'with-csrf', code: 'x', language: 'javascript' },
    });

    expect(response.statusCode).toBe(200);
    const snippet = response.json().result.data;
    expect(snippet.userId).toBe(1);
    // По умолчанию приватный: публикация — осознанное действие автора.
    expect(snippet.visibility).toBe('private');
  });

  /**
   * Access-токен истекает через 15 минут, и cookie пропадает раньше refresh.
   * Ответ «не найден» клиент продлевать не станет — владелец видел «Сниппет не
   * найден» на своём же сниппете и терял несохранённый код.
   */
  describe('приватный сниппет с истёкшим access-токеном', () => {
    let snippetId: number;

    const openSnippet = async (id: number, cookie?: string) => {
      const response = await app.inject({
        method: 'GET',
        url: `/trpc/snippets.getSnippetById?input=${id}`,
        headers: cookie ? { cookie } : {},
      });
      return response.json().error?.data.code ?? 'OK';
    };

    beforeAll(async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/trpc/snippets.createSnippet',
        headers: { cookie: cookieHeader(), 'csrf-token': csrfToken },
        payload: { name: 'expired', code: 'x', language: 'javascript' },
      });
      snippetId = response.json().result.data.id;
    });

    test('владельцу предлагается продлить сессию', async () => {
      const onlyRefresh = `refreshToken=${jar.get('refreshToken')}`;

      expect(await openSnippet(snippetId, cookieHeader())).toBe('OK');
      expect(await openSnippet(snippetId, onlyRefresh)).toBe('UNAUTHORIZED');
    });

    test('ответ не выдаёт, существует ли сниппет', async () => {
      const onlyRefresh = `refreshToken=${jar.get('refreshToken')}`;

      expect(await openSnippet(999_999, onlyRefresh)).toBe('UNAUTHORIZED');
      expect(await openSnippet(snippetId)).toBe('NOT_FOUND');
      expect(await openSnippet(999_999)).toBe('NOT_FOUND');
    });
  });

  /**
   * Ошибка проверки данных должна читаться человеком. tRPC по умолчанию кладёт
   * в message сериализованный ZodError, и интерфейс показывал пользователю
   * строку вида `[{"code":"too_big","maximum":30,...}]`.
   */
  test('ошибка валидации приходит текстом, а не JSON-ом zod', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/snippets.createSnippet',
      headers: { cookie: cookieHeader(), 'csrf-token': csrfToken },
      payload: { name: 'x'.repeat(31), code: 'x', language: 'javascript' },
    });

    const { message } = response.json().error;
    expect(message).not.toContain('too_big');
    expect(message).not.toContain('[{');
    // И по-русски: сообщения zod приходят на английском, их переводим.
    expect(message).not.toMatch(/[A-Za-z]{4,}/);
    expect(message).toContain('имя');
    expect(message).toContain('30');
  });

  test('гость получает UNAUTHORIZED, а не ошибку CSRF', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/snippets.createSnippet',
      payload: { name: 'guest', code: 'x', language: 'javascript' },
    });

    expect(response.json().error.data.code).toBe('UNAUTHORIZED');
  });

  test('неверный пароль не отличается по ответу от неизвестного email', async () => {
    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/trpc/auth.login',
      payload: { email: CREDENTIALS.email, password: 'definitely-wrong' },
    });

    const unknownEmail = await app.inject({
      method: 'POST',
      url: '/trpc/auth.login',
      payload: { email: 'nobody@example.com', password: 'definitely-wrong' },
    });

    expect(wrongPassword.json().error.message).toBe(
      unknownEmail.json().error.message,
    );
    expect(wrongPassword.statusCode).toBe(unknownEmail.statusCode);
  });

  test('повторная регистрация на тот же email — конфликт, а не 500', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.register',
      payload: { ...CREDENTIALS, username: 'othername' },
    });

    expect(response.json().error.data.code).toBe('CONFLICT');
  });

  test('регистрация на занятое имя — тоже конфликт', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.register',
      payload: { ...CREDENTIALS, email: 'other@example.com' },
    });

    expect(response.json().error.data.code).toBe('CONFLICT');
  });

  /**
   * Согласие на обработку персональных данных (#866). Без него обработка не
   * имеет правового основания, поэтому регистрация обязана отклоняться — и
   * версия документа обязана попадать в БД: иначе непонятно, на какую редакцию
   * пользователь согласился.
   */
  test('регистрация без согласия отклоняется', async () => {
    const { consentVersion: _omitted, ...withoutConsent } = CREDENTIALS;
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.register',
      payload: {
        ...withoutConsent,
        username: 'noconsent',
        email: 'noconsent@example.com',
      },
    });

    expect(response.statusCode).toBe(400);
  });

  test('регистрация с неизвестной версией согласия отклоняется', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.register',
      payload: {
        ...CREDENTIALS,
        username: 'oldconsent',
        email: 'oldconsent@example.com',
        consentVersion: '0.1',
      },
    });

    expect(response.json().error.data.code).toBe('BAD_REQUEST');
  });

  test('версия и дата согласия сохраняются', async () => {
    const { db } = await import('../../src/db/connection.ts');
    const { users } = await import('../../src/db/schema/schema.ts');
    const { eq } = await import('drizzle-orm');

    const [row] = await db
      .select({
        version: users.consentVersion,
        givenAt: users.consentGivenAt,
      })
      .from(users)
      .where(eq(users.email, CREDENTIALS.email));

    expect(row.version).toBe(CURRENT_CONSENT_VERSION);
    expect(row.givenAt).toBeInstanceOf(Date);
  });

  test('смена пароля обесценивает старый', async () => {
    const changed = await app.inject({
      method: 'POST',
      url: '/trpc/auth.changePassword',
      headers: { cookie: cookieHeader(), 'csrf-token': csrfToken },
      payload: {
        currentPassword: CREDENTIALS.password,
        newPassword: NEW_PASSWORD,
      },
    });

    expect(changed.statusCode).toBe(200);
    rememberCookies(changed);
    csrfToken = changed.json().result.data.csrfToken;

    const withOld = await app.inject({
      method: 'POST',
      url: '/trpc/auth.login',
      payload: { email: CREDENTIALS.email, password: CREDENTIALS.password },
    });
    expect(withOld.json().error.data.code).toBe('UNAUTHORIZED');

    const withNew = await app.inject({
      method: 'POST',
      url: '/trpc/auth.login',
      payload: { email: CREDENTIALS.email, password: NEW_PASSWORD },
    });
    expect(withNew.statusCode).toBe(200);
    rememberCookies(withNew);
    csrfToken = withNew.json().result.data.csrfToken;
  });

  test('logout гасит сессию: auth.me перестаёт отвечать', async () => {
    const loggedOut = await app.inject({
      method: 'POST',
      url: '/trpc/auth.logout',
      headers: {
        cookie: cookieHeader(),
        'csrf-token': csrfToken,
        // У процедуры нет входных данных, но tRPC требует content-type на POST.
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(loggedOut.statusCode).toBe(200);
    rememberCookies(loggedOut);

    const after = await app.inject({
      method: 'GET',
      url: '/trpc/auth.me',
      headers: { cookie: cookieHeader() },
    });
    expect(after.json().error.data.code).toBe('UNAUTHORIZED');
  });
});
