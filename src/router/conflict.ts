import { TRPCError } from '@trpc/server';

/**
 * Занятое имя или email — ответ CONFLICT с понятным текстом, а не 500.
 *
 * Ловится по ошибке записи, а не отдельным запросом «есть ли такой username»:
 * между проверкой и записью успевает вклиниться другой запрос, а UNIQUE в схеме —
 * единственная надёжная защита. Общая для всех, кто пишет в users: пока разбор
 * жил только в регистрации, смена имени на занятое отвечала «Внутренняя ошибка
 * сервера».
 *
 * Остальные ошибки возвращаются как есть.
 */
export function asConflict(error: unknown): unknown {
  const message = error instanceof Error ? error.message : '';
  if (!message.includes('already exists')) return error;

  return new TRPCError({
    code: 'CONFLICT',
    message: message.includes('Username')
      ? 'Это имя уже занято'
      : 'Этот email уже занят',
  });
}
