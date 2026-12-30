/**
 * Ограничение частоты запросов не должно обходиться заголовком (#858).
 *
 * Тест появился после аудита: `keyGenerator` брал первый элемент
 * X-Forwarded-For напрямую, а fastify создавался без trustProxy. Заголовок
 * подставляет кто угодно — меняя его в каждом запросе, клиент получал новую
 * корзину и перебирал пароль без ограничений. Обратная сторона той же ошибки:
 * за нашим прокси, который заголовок перезаписывает, все посетители попадали в
 * один бакет, и один скрипт мог выключить вход для всех.
 *
 * Здесь режим без доверия прокси: заголовок игнорируется. Режим с доверием —
 * в rateLimitTrustProxy.test.ts, окружение читается один раз на файл.
 */

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createTestDatabase,
  dropTestDatabase,
} from '../src/db/testDatabase.ts';

const TEST_DATABASE = 'runit_test_ratelimit';
process.env.DATABASE_URL = await createTestDatabase(TEST_DATABASE);
// Низкий порог, чтобы тест не делал сотни запросов.
process.env.RATE_LIMIT_AUTH = '2';
process.env.RATE_LIMIT_API = '5';
process.env.RUNNER_ENABLED = 'false';

const { default: getApp } = await import('../src/index.ts');
const { closeDbConnection } = await import('../src/db/connection.ts');

let app: Awaited<ReturnType<typeof getApp>>;

const login = (forwardedFor?: string, url = '/trpc/auth.login', ip?: string) =>
  app.inject({
    method: 'POST',
    url,
    remoteAddress: ip,
    headers: {
      'content-type': 'application/json',
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    // Почта своя у каждого адреса: неудачи по одной и той же блокирует ещё и
    // счётчик в auth/bruteforce.ts, а проверяется здесь не он.
    payload: {
      email: `nobody-${ip ?? 0}@example.com`,
      password: 'whatever-42',
    },
  });

beforeAll(async () => {
  app = await getApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await closeDbConnection();
  await dropTestDatabase(TEST_DATABASE);
});

describe('лимит на вход', () => {
  test('подстановка X-Forwarded-For не обнуляет счётчик', async () => {
    // Три запроса с разными «адресами» в заголовке. TRUST_PROXY не задан,
    // значит заголовку не верим, и все три должны попасть в один счётчик.
    const first = await login('10.0.0.1');
    const second = await login('10.0.0.2');
    const third = await login('10.0.0.3');

    expect(first.statusCode).toBe(401);
    expect(second.statusCode).toBe(401);
    // Порог 2 — третий запрос отвергается лимитером, а не проверкой пароля.
    expect(third.statusCode).toBe(429);
  });

  /**
   * Лимит сравнивал адрес строкой, а роутер регистр и кодирование не различает:
   * вход через `/TRPC/auth.login` не ограничивался совсем.
   */
  test.each([
    ['другим регистром', '/TRPC/auth.login', '10.1.0.1'],
    ['закодированной точкой', '/trpc/auth%2Elogin', '10.1.0.2'],
    ['закодированным префиксом', '/%74rpc/auth.login', '10.1.0.3'],
    ['завершающим слешем', '/trpc/auth.login/', '10.1.0.4'],
  ])('не обходится %s', async (_name, url, ip) => {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await login(undefined, url, ip)).statusCode);
    }

    expect(statuses).toEqual([401, 401, 429]);
  });

  test('пакетный запрос отклоняется, и процедуры в нём не выполняются', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/trpc/auth.login,auth.login?batch=1',
      remoteAddress: '10.1.0.5',
      headers: { 'content-type': 'application/json' },
      payload: {
        0: { email: 'nobody@example.com', password: 'whatever-42' },
        1: { email: 'nobody@example.com', password: 'whatever-43' },
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).not.toContain('UNAUTHORIZED');
  });

  test('обычные запросы не расходуют попытки входа', async () => {
    const ip = '10.1.0.6';
    for (let i = 0; i < 4; i += 1) {
      await app.inject({ url: '/trpc/auth.me', remoteAddress: ip });
    }

    expect((await login(undefined, undefined, ip)).statusCode).toBe(401);
  });

  test('общий лимит действует и на адрес другим регистром', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await app.inject({
        url: '/TRPC/auth.me',
        remoteAddress: '10.1.0.7',
      });
      statuses.push(response.statusCode);
    }

    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});
