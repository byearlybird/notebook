import { useStore } from "@nanostores/react";
import { postToAi } from "@studio/app/ai";
import { Err, localDayKey, Ok, orThrow, parseJSON } from "@studio/utils";
import type { DayKey, Result } from "@studio/utils";
import { map } from "nanostores";
import type { EntryDay } from "../entries/entry-model";
import { useRecapActions } from "../entries/use-notebook";
import type { HabitLane } from "../habits/habit-lanes";
import type { RecapActions } from "./recap-actions";
import { weekOutline } from "./recap-week";
import { parseRecapResponse } from "./recap-response";

/** A recap under way or failed, for the week it was asked of; settled ones are dropped. */
export type Recapping =
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

// Module state rather than component state: the week's slot can scroll out of the
// window and unmount while the request is out, and the recap still lands.
// A key for each week, so a change to one re-renders only that week's slot.
const $recappings = map<Partial<Record<DayKey, Recapping>>>({});

/**
 * A week's recap request: whether one is out or failed, and how to send one,
 * with the week as given, so what is sent is what the reader sees.
 */
export function useRecapRequest(
  weekStart: Date,
  days: readonly EntryDay[],
  lanes: readonly HabitLane[],
): { recapping: Recapping | undefined; request: () => void } {
  const weekKey = localDayKey(weekStart);
  const recapping = useStore($recappings, { keys: [weekKey] })[weekKey];
  const { saveRecap } = useRecapActions();
  return {
    recapping,
    request: () => void recapWeek(weekKey, weekOutline(days, lanes), saveRecap),
  };
}

/**
 * Sends a week's outline to the ai service and saves the summary as the
 * week's recap. Only the outline leaves the device, and only on request. A
 * second request for the same week while one is under way is ignored.
 */
async function recapWeek(
  weekStart: DayKey,
  outline: string,
  saveRecap: RecapActions["saveRecap"],
): Promise<void> {
  if ($recappings.get()[weekStart]?.kind === "working") return;
  if (outline === "") {
    $recappings.setKey(weekStart, { kind: "failed", message: "Nothing was written that week." });
    return;
  }
  $recappings.setKey(weekStart, { kind: "working" });
  try {
    const summary = await requestSummary(outline);
    if (!summary.ok) {
      console.error("Failed to recap the week", summary.error);
      $recappings.setKey(weekStart, { kind: "failed", message: summary.error });
      return;
    }
    await saveRecap(weekStart, summary.value, new Date().toISOString());
    $recappings.setKey(weekStart, undefined);
  } catch (failure) {
    console.error("Failed to recap the week", failure);
    // A reply of the wrong shape, or a failed write, is a bug; the user can still try again.
    $recappings.setKey(weekStart, {
      kind: "failed",
      message: "Couldn't recap that week. Try again.",
    });
  }
}

/**
 * Asks the ai Worker to summarise an outline. The error is a sentence to show:
 * the Worker refuses text it can't take with a 400. A reply that isn't the
 * expected shape is a bug in the service, not bad input, so it throws.
 */
async function requestSummary(outline: string): Promise<Result<string, string>> {
  const reply = await postToAi("recap", { text: outline });
  if (!reply.ok) return reply;
  const { ok, status, body } = reply.value;
  if (!ok) {
    return Err(
      status === 400
        ? "That week has too much written to recap in one go."
        : "The ai service couldn't recap that week. Try again in a moment.",
    );
  }
  const json = parseJSON(body, "recap response");
  return Ok(orThrow(json.ok ? parseRecapResponse(json.value) : json, "recap response"));
}
