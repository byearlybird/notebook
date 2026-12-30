/** By UTF-16 code unit, not locale: sort keys, IDs and day keys order this way. */
export function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
