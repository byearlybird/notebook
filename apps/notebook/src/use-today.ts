import { addDays, isSameDay } from "@studio/utils";
import { useEffect, useState } from "react";

/** Today's date, moving on at local midnight while the app stays open. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const tomorrow = addDays(today, 1);
    const timeout = window.setTimeout(() => setToday(new Date()), tomorrow.getTime() - Date.now());
    return () => window.clearTimeout(timeout);
  }, [today]);
  // Timers don't fire while the machine sleeps, so catch up when the window
  // regains focus, or becomes visible for an installed app resuming on a phone,
  // where focus isn't dependable. Keep the same Date on the same day to avoid
  // re-rendering.
  useEffect(() => {
    const refreshToday = () => {
      const now = new Date();
      setToday((current) => (isSameDay(current, now) ? current : now));
    };
    window.addEventListener("focus", refreshToday);
    document.addEventListener("visibilitychange", refreshToday);
    return () => {
      window.removeEventListener("focus", refreshToday);
      document.removeEventListener("visibilitychange", refreshToday);
    };
  }, []);
  return today;
}
