import { randomInt } from 'node:crypto';

/**
 * Основание 36 — цифры и латинские буквы. Прежний формат слагов.
 */
export const BASE36_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * Случайная строка из заданного алфавита.
 *
 * randomInt, а не Math.random: короткий код и слаг — единственный секрет
 * доступа к сниппетам уровня link, а состояние Math.random в V8
 * восстанавливается по нескольким выдачам, после чего предсказываются все
 * следующие. randomInt берёт байты из CSPRNG и сам отбрасывает значения,
 * выходящие за диапазон, поэтому здесь нет и смещения, которое дал бы
 * остаток от деления.
 */
export function randomString(
  length: number,
  alphabet: string = BASE36_ALPHABET,
): string {
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += alphabet[randomInt(alphabet.length)];
  }
  return result;
}
