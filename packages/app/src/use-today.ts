import { useStore } from "@nanostores/react";
import { addDays, isSameDay } from "@studio/utils";
import { atom, onMount } from "nanostores";

/** Today's date. It keeps the same Date for the whole day, so only a new day re-renders its readers. */
const $today = atom(new Date());

// One timer and one pair of listeners for the whole app, held only while something shows today.
onMount($today, () => {
  let timeout: number | undefined;
  const refreshToday = () => {
    const now = new Date();
    if (!isSameDay($today.get(), now)) $today.set(now);
    window.clearTimeout(timeout);
    timeout = window.setTimeout(refreshToday, addDays(now, 1).getTime() - now.getTime());
  };
  refreshToday();
  // Timers don't fire while the machine sleeps, so catch up when the window
  // regains focus, or becomes visible for an app resuming on a phone,
  // where focus isn't dependable.
  window.addEventListener("focus", refreshToday);
  document.addEventListener("visibilitychange", refreshToday);
  return () => {
    window.clearTimeout(timeout);
    window.removeEventListener("focus", refreshToday);
    document.removeEventListener("visibilitychange", refreshToday);
  };
});

/** Today's date, moving on at local midnight while the app stays open. */
export function useToday(): Date {
  return useStore($today);
}
