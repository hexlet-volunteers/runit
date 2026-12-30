import { reportError } from '../monitoring.ts';
import { dockerEnv, runnerConfig } from './config.ts';
import { specFor } from './languages.ts';
import { type ProcessResult, runProcess } from './process.ts';
import { RUNNER_LANGUAGES } from './types.ts';

/**
 * Уборка контейнеров раннера, оставшихся без присмотра: после аварийного
 * завершения сервера (деплой, OOM, kill -9) или неудачного `docker rm`. Сам
 * docker их не остановит, и бесконечный цикл жёг бы CPU дальше.
 *
 * Осиротевший контейнер узнаём по возрасту. Раньше при старте удалялись все
 * контейнеры раннера, и новый экземпляр сервера обрывал программы, которые в
 * этот момент исполнял соседний, — на каждом деплое (#967). Сравнивать со
 * временем старта сервера тоже нельзя: живой запуск соседа начался раньше.
 * А вот дольше своего лимита времени живой запуск не существует — сервер
 * удаляет его по таймауту.
 */

/** Запас сверх лимита: создание и удаление контейнера, расхождение часов. */
const ORPHAN_MARGIN_MS = 60_000;

/** Самый долгий разрешённый запуск среди всех языков плюс запас. */
export const orphanAgeMs = (): number =>
  Math.max(
    runnerConfig.limits.timeoutMs,
    ...RUNNER_LANGUAGES.map(
      (language) => specFor(language).limits?.timeoutMs ?? 0,
    ),
  ) + ORPHAN_MARGIN_MS;

/**
 * Id осиротевших контейнеров из вывода `docker ps`.
 *
 * Строка выглядит как `3f2a… 2026-12-30 14:10:23 +0300 MSK`. Название пояса
 * отбрасываем — Date его не понимает, а смещение уже есть. Непонятную дату
 * пропускаем: лучше оставить лишний контейнер, чем удалить чужой живой.
 */
export function findOrphans(psOutput: string, now: number): string[] {
  const maxAge = orphanAgeMs();

  return psOutput.split('\n').flatMap((line) => {
    const match = line.match(
      /^([0-9a-f]+) (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\S* ([+-]\d{2})(\d{2})/,
    );
    if (!match) return [];

    const [, id, date, time, offsetHours, offsetMinutes] = match;
    const createdAt = Date.parse(
      `${date}T${time}${offsetHours}:${offsetMinutes}`,
    );
    return now - createdAt > maxAge ? [id] : [];
  });
}

const docker = (
  args: string[],
  run: typeof runProcess,
): Promise<ProcessResult> =>
  run({
    bin: runnerConfig.dockerBin,
    args,
    input: '',
    timeoutMs: 30_000,
    maxOutputBytes: 1024 * 1024,
    env: dockerEnv(),
  });

export async function sweepOrphans(
  run: typeof runProcess = runProcess,
  now: number = Date.now(),
): Promise<void> {
  const list = await docker(
    [
      'ps',
      '-a',
      '--no-trunc',
      '--filter',
      'label=runit-runner',
      '--format',
      '{{.ID}} {{.CreatedAt}}',
    ],
    run,
  );
  // Docker недоступен — убирать нечего. Об этом уже говорит статус раннера.
  if (list.exitCode !== 0) return;

  const orphans = findOrphans(list.stdout, now);
  if (orphans.length > 0) {
    await docker(['rm', '-f', '--volumes', ...orphans], run);
  }
}

const SWEEP_INTERVAL_MS = 5 * 60_000;

/**
 * При старте и дальше по расписанию. Одного прохода при старте мало: контейнер,
 * осиротевший секунду назад, ещё не отличить от живого.
 */
export function startOrphanSweeper(): NodeJS.Timeout {
  const sweep = () => {
    sweepOrphans().catch((error) =>
      reportError(error, { where: 'runner-orphans' }),
    );
  };

  sweep();
  const interval = setInterval(sweep, SWEEP_INTERVAL_MS);
  interval.unref();
  return interval;
}
