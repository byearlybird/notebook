import { Err, Ok } from "../../utils/result";
import type { Result } from "../../utils/result";
import type { CalendarOccurrence } from "./calendar-event";
import type { ExpandRequest } from "./calendar-worker";

/** A rule that never ends expanding must not spin forever. */
const EXPAND_TIMEOUT_MS = 10_000;

const EXPAND_FAILED = "Couldn't read the calendars' events.";

export function expandOccurrences(
  request: ExpandRequest,
): Promise<Result<CalendarOccurrence[], string>> {
  return new Promise((resolve) => {
    // Bundled from calendar-worker.ts (worker-entrypoints.ts). Load failures reach `onerror` too, since the worker is a module.
    const worker = new Worker("/workers/calendar-worker.js", { type: "module" });
    const finish = (result: Result<CalendarOccurrence[], string>) => {
      clearTimeout(timeout);
      worker.terminate();
      resolve(result);
    };
    const timeout = setTimeout(() => {
      console.error("The calendar worker took too long");
      finish(Err(EXPAND_FAILED));
    }, EXPAND_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<CalendarOccurrence[]>) => finish(Ok(event.data));
    worker.onerror = (event) => {
      console.error("The calendar worker failed", event.message);
      finish(Err(EXPAND_FAILED));
    };
    worker.postMessage(request);
  });
}
