/** By UTF-16 code unit, not locale: sort keys, IDs and day keys order this way. */
export function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
