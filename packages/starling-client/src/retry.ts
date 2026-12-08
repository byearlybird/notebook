/**
 * How long to wait before retrying after `failures` failures in a row: `baseMs`
 * doubling with each, up to 16 times it and at most `maxMs`, then jittered down
 * by up to half so clients that failed together do not retry together.
 */
export function retryDelayMs(
  failures: number,
  { baseMs, maxMs }: { baseMs: number; maxMs: number },
): number {
  return Math.min(maxMs, baseMs * 2 ** Math.min(failures, 4)) * (0.5 + Math.random() * 0.5);
}
