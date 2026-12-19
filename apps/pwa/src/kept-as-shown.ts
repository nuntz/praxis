/**
 * What a list read again holds, each item kept as the object already shown where it reads the
 * same, so a row the person has the focus in, or a fold opened in, stays the element it was.
 */
export function keptAsShown<T>(shown: readonly T[], read: readonly T[]): T[] {
  const was = new Map(shown.map((item) => [JSON.stringify(item), item]));
  return read.map((item) => was.get(JSON.stringify(item)) ?? item);
}
