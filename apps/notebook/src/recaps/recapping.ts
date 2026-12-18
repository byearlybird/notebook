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

export type Recapping =
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

// Module state, since the week's slot can scroll out of the window and unmount while the request is
// out, and the recap still lands.
const $recappings = map<Partial<Record<DayKey, Recapping>>>({});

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

/** Only the outline leaves the device, and only on request. */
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
    $recappings.setKey(weekStart, {
      kind: "failed",
      message: "Couldn't recap that week. Try again.",
    });
  }
}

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
