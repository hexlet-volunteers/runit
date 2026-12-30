import { describe, expect, test, vi } from 'vitest';
import {
  findOrphans,
  orphanAgeMs,
  sweepOrphans,
} from '../../src/runner/orphans.ts';
import type {
  ProcessResult,
  RunProcessOptions,
} from '../../src/runner/process.ts';

const NOW = Date.parse('2026-12-30T12:00:00Z');

/** Строка `docker ps` для контейнера заданного возраста, время — в поясе +0300. */
const row = (id: string, ageMs: number): string => {
  const local = new Date(NOW - ageMs + 3 * 3_600_000).toISOString();
  return `${id} ${local.slice(0, 10)} ${local.slice(11, 19)} +0300 MSK`;
};

const result = (over: Partial<ProcessResult>): ProcessResult => ({
  stdout: '',
  stderr: '',
  exitCode: 0,
  signal: null,
  timedOut: false,
  truncated: false,
  ...over,
});

const dockerWith = (psOutput: string) =>
  vi.fn(async (opts: RunProcessOptions) =>
    result({ stdout: opts.args[0] === 'ps' ? psOutput : '' }),
  );

describe('findOrphans', () => {
  test('живой запуск соседнего экземпляра не считается осиротевшим', () => {
    // 20 с — самый долгий лимит языка; контейнер при этом старше нового сервера.
    expect(findOrphans(row('aaa111', 20_000), NOW)).toEqual([]);
  });

  test('контейнер, переживший любой лимит, — осиротевший', () => {
    const output = [
      row('aaa111', 5_000),
      row('bbb222', orphanAgeMs() + 1_000),
      '',
    ].join('\n');
    expect(findOrphans(output, NOW)).toEqual(['bbb222']);
  });

  test('смещение часового пояса учитывается', () => {
    const stale = 'ccc333 2026-12-30 05:00:00 -0500 EST';
    const fresh = 'ddd444 2026-12-30 07:00:00 -0500 EST';
    expect(findOrphans(`${stale}\n${fresh}`, NOW)).toEqual(['ccc333']);
  });

  test('непонятная дата не приводит к удалению', () => {
    expect(findOrphans('eee555 вчера\neee666', NOW)).toEqual([]);
  });
});

describe('sweepOrphans', () => {
  test('удаляет только осиротевшие', async () => {
    const run = dockerWith(
      `${row('aaa111', 5_000)}\n${row('bbb222', 3_600_000)}\n`,
    );
    await sweepOrphans(run, NOW);

    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][0].args).toEqual([
      'rm',
      '-f',
      '--volumes',
      'bbb222',
    ]);
  });

  test('удалять нечего — docker rm не вызывается', async () => {
    const run = dockerWith(row('aaa111', 5_000));
    await sweepOrphans(run, NOW);
    expect(run).toHaveBeenCalledTimes(1);
  });

  test('docker недоступен — тихо ничего не делает', async () => {
    const run = vi.fn(async () =>
      result({ exitCode: null, spawnErrorCode: 'ENOENT' }),
    );
    await sweepOrphans(run, NOW);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
