/**
 * Языки, которые исполняет сервер (в docker) — список должен совпадать с
 * RUNNER_LANGUAGES на бэкенде (src/runner/types.ts).
 * JavaScript исполняется в браузере (Web Worker), HTML/CSS — рендерятся как превью.
 */
export const SERVER_LANGUAGES = new Set([
  'python',
  'php',
  'ruby',
  'java',
  'typescript',
  'go',
  'cpp',
  'sql',
  'bash',
]);
