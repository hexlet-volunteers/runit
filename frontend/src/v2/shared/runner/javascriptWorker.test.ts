import { createContext, runInContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WORKER_SOURCE } from './javascript';
import type { ConsoleLine } from './types';

/**
 * Асинхронный вывод сниппета.
 *
 * Раньше результат уходил сразу после синхронной части, и всё, что печатали
 * setTimeout и промисы, терялось: на `setTimeout(() => console.log(1))` консоль
 * оставалась пустой, хотя код верный.
 *
 * Воркера в jsdom нет, поэтому его код выполняется в отдельном контексте с
 * поддельным `self` — это тот же текст, который работает у пользователя.
 */

interface Result {
  lines: ConsoleLine[];
  exitCode: number;
}

const run = (code: string, timeoutMs = 5_000) => {
  const results: Result[] = [];
  const listeners: Record<string, (event: unknown) => void> = {};

  /** Ошибка в таймере приходит воркеру событием error, а не исключением. */
  const guarded = (handler: () => void) => () => {
    try {
      handler();
    } catch (error) {
      listeners.error?.({ error, preventDefault: () => {} });
    }
  };

  const worker: Record<string, unknown> = {
    console: {},
    setTimeout: (handler: () => void, delay?: number) =>
      setTimeout(guarded(handler), delay),
    setInterval: (handler: () => void, delay?: number) =>
      setInterval(guarded(handler), delay),
    clearTimeout: (id: number) => clearTimeout(id),
    clearInterval: (id: number) => clearInterval(id),
    // Копия, как у настоящего postMessage: печатать после ответа уже нельзя.
    postMessage: (result: Result) => results.push(structuredClone(result)),
    addEventListener: (name: string, listener: (event: unknown) => void) => {
      listeners[name] = listener;
    },
  };
  worker.self = worker;

  runInContext(WORKER_SOURCE, createContext(worker));
  (worker.onmessage as (event: unknown) => void)({
    data: { code, stdin: '', timeoutMs },
  });

  return {
    results,
    text: () => results[0]?.lines.map((line) => line.text),
  };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('асинхронный вывод', () => {
  test('setTimeout, в том числе вложенный', async () => {
    const { results, text } = run(`
      console.log('start');
      setTimeout((name) => {
        console.log(name);
        setTimeout(() => console.log('inner'), 1000);
      }, 500, 'outer');
    `);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(text()).toEqual(['start', 'outer', 'inner']);
    expect(results).toHaveLength(1);
    expect(results[0].exitCode).toBe(0);
  });

  test('промисы и async/await', async () => {
    const { text } = run(`
      const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      (async () => {
        console.log('a');
        await pause(100);
        console.log('b');
      })();
      Promise.resolve().then(() => console.log('micro'));
    `);
    await vi.advanceTimersByTimeAsync(500);

    expect(text()).toEqual(['a', 'micro', 'b']);
  });

  test('setInterval до clearInterval', async () => {
    const { text } = run(`
      let n = 0;
      const id = setInterval(() => {
        n += 1;
        console.log(n);
        if (n === 3) clearInterval(id);
      }, 100);
    `);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(text()).toEqual(['1', '2', '3']);
  });

  test('отменённый таймер не задерживает результат', async () => {
    const { results } = run('clearTimeout(setTimeout(() => {}, 4000));');
    await vi.advanceTimersByTimeAsync(100);

    expect(results).toHaveLength(1);
  });

  test('синхронный код отвечает сразу, без ожидания предела', async () => {
    const { text } = run("console.log('done');");
    await vi.advanceTimersByTimeAsync(50);

    expect(text()).toEqual(['done']);
  });
});

describe('ошибки и предел времени', () => {
  test('ошибка в таймере не съедает предыдущий вывод', async () => {
    const { results, text } = run(`
      console.log('before');
      setTimeout(() => { throw new Error('boom'); }, 10);
      setTimeout(() => console.log('after'), 1000);
    `);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(text()).toEqual(['before', 'boom']);
    expect(results[0].exitCode).toBe(1);
  });

  test('ошибка в синхронной части завершает сниппет сразу', () => {
    const { results, text } = run(
      "setTimeout(() => console.log('late')); throw new Error('boom');",
    );

    expect(text()).toEqual(['boom']);
    expect(results[0].exitCode).toBe(1);
  });

  test('бесконечный setInterval обрывается, но вывод остаётся', async () => {
    const { results, text } = run(
      "setInterval(() => console.log('tick'), 1000);",
      5_000,
    );
    // Раньше предела страницы: иначе её ответ был бы без вывода.
    await vi.advanceTimersByTimeAsync(4_900);

    expect(text()).toEqual([
      'tick',
      'tick',
      'tick',
      'tick',
      'Превышен лимит времени (5 c)',
    ]);
    expect(results[0].exitCode).toBe(1);
  });
});
