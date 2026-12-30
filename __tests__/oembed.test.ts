/**
 * Адрес сервиса в oEmbed и метатегах не зависит от заголовков запроса (#970).
 */

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createTestDatabase,
  dropTestDatabase,
} from '../src/db/testDatabase.ts';

const TEST_DATABASE = 'runit_test_oembed';
process.env.DATABASE_URL = await createTestDatabase(TEST_DATABASE);
process.env.RUNNER_ENABLED = 'false';
// Уязвим был случай без настройки: адрес брался из заголовков. Пустая строка, а
// не delete — иначе значение подставил бы локальный .env.
process.env.PUBLIC_BASE_URL = '';

const { default: getApp } = await import('../src/index.ts');
const { db, closeDbConnection } = await import('../src/db/connection.ts');
const { snippets } = await import('../src/db/schema/schema.ts');

const SPOOFED = {
  host: 'evil.example',
  'x-forwarded-host': 'evil.example',
  'x-forwarded-proto': 'http',
};

let app: Awaited<ReturnType<typeof getApp>>;

beforeAll(async () => {
  app = await getApp();
  await app.ready();
  await db.insert(snippets).values({
    name: 'demo',
    code: 'console.log(1)',
    language: 'javascript',
    slug: 'demo',
    visibility: 'public',
    shortCode: 'emb12345',
  });
});

afterAll(async () => {
  await app.close();
  await closeDbConnection();
  await dropTestDatabase(TEST_DATABASE);
});

describe('подмена Host', () => {
  test('не попадает в iframe из /oembed', async () => {
    const response = await app.inject({
      url: '/oembed?url=https://runit.example.org/s/emb12345',
      headers: SPOOFED,
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('evil.example');
    expect(response.json().html).toContain(
      'src="http://localhost:3000/embed/s/emb12345"',
    );
  });

  test('не попадает в метатеги страницы сниппета', async () => {
    const response = await app.inject({
      url: '/s/emb12345/meta',
      headers: SPOOFED,
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('evil.example');
    expect(response.body).toContain(
      '<meta property="og:url" content="http://localhost:3000/s/emb12345">',
    );
  });
});
