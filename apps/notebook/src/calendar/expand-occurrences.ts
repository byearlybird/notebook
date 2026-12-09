import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { CalendarOccurrence } from "./calendar-event";
import type { ExpandRequest } from "./calendar-worker";

/** Long enough for years of weekly events; a rule that never ends expanding must not spin forever. */
const EXPAND_TIMEOUT_MS = 10_000;

const EXPAND_FAILED = "Couldn't read the calendars' events.";

/**
 * The occurrences of the calendars' events in the request's range, expanded
 * in a worker of its own (`calendar-worker.ts`). A worker that fails to load,
 * throws or takes too long fails the read rather than leaving it loading.
 */
export function expandOccurrences(
  request: ExpandRequest,
): Promise<Result<CalendarOccurrence[], string>> {
  return new Promise((resolve) => {
    // Load failures reach `onerror` too, since the worker is a module.
    const worker = new Worker(new URL("./calendar-worker.ts", import.meta.url), { type: "module" });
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
