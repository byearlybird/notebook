import { useState } from "react";

/**
 * The last read that landed, for a read that starts over when its deps change:
 * the previous rows stay on screen until the new ones are in, rather than
 * blinking out. Undefined until the first read.
 */
export function useLastRead<T>(latest: T | undefined): T | undefined {
  const [shown, setShown] = useState<T | undefined>(undefined);
  // Set during render, which React settles before painting, so no stale frame shows.
  if (latest !== undefined && latest !== shown) setShown(latest);
  return shown;
}
