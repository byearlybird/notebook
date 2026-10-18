import { useEffect, useState } from "react";

/**
 * Keeps the screen on while mounted, where the browser allows it, and says
 * whether it is on. A refusal (low battery, an unsupported browser) leaves the
 * screen to sleep as usual: there is nothing more useful to do about it.
 */
export function useScreenWakeLock(): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let unmounted = false;

    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      if (sentinel && !sentinel.released) return;
      try {
        sentinel = await navigator.wakeLock.request("screen");
      } catch (error) {
        console.warn("Could not keep the screen on", error);
        return;
      }
      if (unmounted) {
        void sentinel.release();
        return;
      }
      setHeld(true);
      sentinel.addEventListener("release", () => setHeld(false));
    };

    // The browser drops the lock whenever the page is hidden, so take it again on return.
    const onVisibilityChange = () => void acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);
    void acquire();

    return () => {
      unmounted = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void sentinel?.release();
    };
  }, []);

  return held;
}
