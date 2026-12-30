import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { reportError } from '../monitoring.ts';
import { type Availability, checkDaemon, checkImage } from './availability.ts';
import { dockerEnv, imageTagFor, runnerConfig } from './config.ts';
import { buildDockerArgs } from './dockerArgs.ts';
import { specFor } from './languages.ts';
import { type ProcessResult, runProcess } from './process.ts';
import { tryAcquire } from './slots.ts';
import type { RunLimits, RunnerLanguage, RunOutput } from './types.ts';

export interface RunParams {
  language: RunnerLanguage;
  code: string;
  stdin?: string;
}

/** Внедряемые зависимости — чтобы тестировать все ветки без docker. */
export interface RunDeps {
  runProcess: typeof runProcess;
  checkDaemon: () => Promise<Availability>;
  checkImage: (language: string) => Promise<Availability>;
}

const defaultDeps: RunDeps = { runProcess, checkDaemon, checkImage };

const unavailable = (
  language: string,
  message: string,
  startedAt: number,
): RunOutput => ({
  status: 'unavailable',
  language,
  stdout: '',
  stderr: '',
  exitCode: null,
  durationMs: Math.round(performance.now() - startedAt),
  truncated: false,
  message,
});

/**
 * Убитый `docker run` НЕ убивает контейнер: с --rm демон уберёт его только когда тот
 * завершится сам, а бесконечный цикл не завершится. Поэтому удаляем принудительно
 * по имени. detached + unref, чтобы не задерживать ответ пользователю.
 */
const forceRemoveContainer = (containerName: string) => {
  try {
    const child = spawn(
      runnerConfig.dockerBin,
      ['rm', '-f', '--volumes', containerName],
      {
        env: dockerEnv(),
        detached: true,
        stdio: 'ignore',
      },
    );
    child.unref();
  } catch {
    // best-effort: орфанов дочистит sweepOrphans (orphans.ts)
  }
};

const internalError = (language: string, startedAt: number): RunOutput => ({
  status: 'internal_error',
  language,
  stdout: '',
  stderr: '',
  exitCode: null,
  durationMs: Math.round(performance.now() - startedAt),
  truncated: false,
  message: 'Не удалось запустить код из-за внутренней ошибки сервера.',
});

const mapResult = (
  language: string,
  result: ProcessResult,
  limits: RunLimits,
  startedAt: number,
): RunOutput => {
  const durationMs = Math.round(performance.now() - startedAt);

  if (result.spawnErrorCode === 'ENOENT') {
    return unavailable(
      language,
      'Docker не установлен на сервере — серверное исполнение недоступно.',
      startedAt,
    );
  }

  if (result.timedOut) {
    return {
      status: 'timeout',
      language,
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: null,
      durationMs,
      truncated: result.truncated,
      message: `Превышен лимит времени (${Math.round(limits.timeoutMs / 1000)} c)`,
    };
  }

  if (result.truncated) {
    return {
      status: 'output_limit',
      language,
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      durationMs,
      truncated: true,
      message: `Вывод обрезан: превышен лимит ${Math.round(limits.maxOutputBytes / 1024)} КБ`,
    };
  }

  /**
   * Процесс не запустился по другой причине: лимит процессов (EAGAIN), нет прав
   * (EACCES). Раньше это уходило как «ok» с пустым выводом: человек видел
   * успешный запуск, а в логе не оставалось ничего (#968).
   *
   * После таймаута и лимита вывода — намеренно: там процесс работал, а ошибка
   * могла прийти от неудачной попытки его остановить.
   */
  if (result.spawnErrorCode) {
    reportError(new Error(`docker не запустился: ${result.spawnErrorCode}`), {
      where: 'runner',
      language,
    });
    return internalError(language, startedAt);
  }

  return {
    status: 'ok',
    language,
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    durationMs,
    truncated: false,
    message: null,
  };
};

export async function runCode(
  params: RunParams,
  deps: RunDeps = defaultDeps,
): Promise<RunOutput> {
  const startedAt = performance.now();
  const { language, code } = params;
  const stdin = params.stdin ?? '';

  if (!runnerConfig.enabledLanguages.includes(language)) {
    return unavailable(
      language,
      `Язык ${language} отключён на этом сервере.`,
      startedAt,
    );
  }

  const daemon = await deps.checkDaemon();
  if (!daemon.ok) return unavailable(language, daemon.message, startedAt);

  const image = await deps.checkImage(language);
  if (!image.ok) return unavailable(language, image.message, startedAt);

  const release = tryAcquire();
  if (!release) {
    return {
      ...unavailable(
        language,
        'Сервер занят: слишком много одновременных запусков. Повторите через несколько секунд.',
        startedAt,
      ),
      status: 'busy',
    };
  }

  const spec = specFor(language);
  const limits: RunLimits = { ...runnerConfig.limits, ...spec.limits };
  const containerName = `runit-run-${randomUUID()}`;

  try {
    const fileName = spec.fileName(code);
    const source = spec.prepare ? spec.prepare(code) : code;

    /**
     * Код едет первой строкой stdin в base64, а не файлом на диске.
     *
     * Раньше он писался во временный каталог приложения и монтировался в
     * контейнер (`-v /tmp/xxx:/app:ro`). Путь монтирования разбирает демон, а не
     * тот, кто вызывает CLI, поэтому это работало ровно там, где приложение и
     * демон видят одну файловую систему. В прод-схемах — приложение в
     * контейнере или демон на отдельном runner-хосте — контейнер получал пустой
     * /app и отвечал «can't open file '/app/main.py'», хотя сам поднимался.
     *
     * base64 выбран потому, что это одна строка без переводов и без кавычек:
     * пролог внутри контейнера читает ровно её (`IFS= read -r`), а всё
     * остальное в stdin достаётся программе как её собственный ввод.
     */
    const input = `${Buffer.from(source, 'utf8').toString('base64')}\n${stdin}`;

    const result = await deps.runProcess({
      bin: runnerConfig.dockerBin,
      args: buildDockerArgs({
        spec,
        limits,
        containerName,
        imageTag: imageTagFor(language),
        fileName,
        seccompProfile: runnerConfig.seccompProfile,
      }),
      input,
      timeoutMs: limits.timeoutMs,
      maxOutputBytes: limits.maxOutputBytes,
      env: dockerEnv(),
      onKill: () => forceRemoveContainer(containerName),
    });

    return mapResult(language, result, limits, startedAt);
  } catch (error) {
    console.error('[runner] internal error:', error);
    return internalError(language, startedAt);
  } finally {
    release();
  }
}
