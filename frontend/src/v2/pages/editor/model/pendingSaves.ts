/**
 * Незавершённые сохранения по id сниппета.
 *
 * Живут на уровне модуля, а не в хуке: последнее сохранение уходит в момент,
 * когда редактор уже закрывается, и ждать его некому. Без этой очереди быстрый
 * возврат в тот же сниппет обгонял бы сохранение: сервер отдавал старый код, и
 * первая же правка записывала его поверх нового.
 */
const pending = new Map<number, Promise<unknown>>();

/**
 * Ставит сохранение в очередь этого сниппета. Именно в очередь, а не
 * параллельно: два запроса подряд могут дойти до сервера в обратном порядке, и
 * в базе остался бы более старый код.
 */
export function enqueueSave<T>(
  snippetId: number,
  save: () => Promise<T>,
): Promise<T> {
  const previous = pending.get(snippetId);
  // Неудача предыдущего сохранения не должна отменять следующее.
  const current = previous ? previous.then(save, save) : save();

  pending.set(snippetId, current);
  const forget = () => {
    if (pending.get(snippetId) === current) pending.delete(snippetId);
  };
  current.then(forget, forget);

  return current;
}

/** Ждёт, пока сохранения сниппета закончатся. Их ошибки здесь не важны. */
export async function waitForPendingSaves(snippetId: number): Promise<void> {
  await pending.get(snippetId)?.catch(() => undefined);
}
