/**
 * Lets each key through `limit` times a period, and answers whether it did. The count is this
 * process's own, so every replica and restart starts another.
 */
export function createRateLimit({
  limit,
  periodMs,
}: {
  limit: number;
  periodMs: number;
}): (key: string) => boolean {
  const counts = new Map<string, number>();
  let periodEndsAtMs = 0;

  return (key) => {
    const nowMs = Date.now();
    // One period for every key, so clearing it is all that keeps the map from growing for good
    if (nowMs >= periodEndsAtMs) {
      counts.clear();
      periodEndsAtMs = nowMs + periodMs;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}
