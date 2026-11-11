/** A list marker a pasted line may lead with: a dash, star or bullet and the space after it. */
const BULLET_PREFIX = /^[-*•]\s+/;

/**
 * The rows pasted text makes. Text of more than one line is pasted as rows:
 * each non-blank line becomes one, trimmed and without a leading bullet. A
 * single line with a line break, as a copied line often carries, is pasted as
 * it is, without the break.
 */
export function pastedLines(pasted: string): string[] {
  const lines = pasted.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length <= 1) return lines;
  return lines.map((line) => line.trim().replace(BULLET_PREFIX, ""));
}
