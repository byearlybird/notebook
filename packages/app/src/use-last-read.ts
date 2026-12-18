import { useState } from "react";

/** The previous rows stay on screen while a read starts over, rather than blinking out. */
export function useLastRead<T>(latest: T | undefined): T | undefined {
  const [shown, setShown] = useState<T | undefined>(undefined);
  // Set during render, which React settles before painting, so no stale frame shows.
  if (latest !== undefined && latest !== shown) setShown(latest);
  return shown;
}
