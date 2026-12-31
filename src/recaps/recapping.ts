import { useStore } from "@nanostores/react";
import { map } from "nanostores";
import { Err, Ok } from "../utils/result";
import { localDayKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import type { Result } from "../utils/result";
import type { EntryDay } from "../libs/entries/entry-model";
import { useNotebooks } from "../notebooks/use-notebooks";
import { useRecapActions } from "../use-notebook";
import type { HabitLane } from "../libs/habits/habit-lanes";
import { RecapReplySchema } from "../libs/recaps/recap-api";
import type { RecapRequest } from "../libs/recaps/recap-api";
import type { RecapActions } from "../libs/recaps/recap-actions";
import { weekOutline } from "../libs/recaps/recap-week";
import { platform } from "../platform/platform";

export type Recapping =
  { readonly kind: "working" } | { readonly kind: "failed"; readonly message: string };

// Module state, since the week's slot can scroll out of the window and unmount while the request is
// out, and the recap still lands. Keyed by notebook as well as week, since switching notebooks
// keeps the page.
const $recappings = map<Partial<Record<string, Recapping>>>({});

export function useRecapRequest(
  weekStart: Date,
  days: readonly EntryDay[],
  lanes: readonly HabitLane[],
): { recapping: Recapping | undefined; request: () => void } {
  const weekKey = localDayKey(weekStart);
  const { open } = useNotebooks();
  const key = `${open.id}:${weekKey}`;
  const recapping = useStore($recappings, { keys: [key] })[key];
  const { saveRecap } = useRecapActions();
  return {
    recapping,
    request: () => void recapWeek(key, weekKey, weekOutline(days, lanes), saveRecap),
  };
}

/** Only the outline leaves the device, and only on request. */
async function recapWeek(
  key: string,
  weekStart: DayKey,
  outline: string,
  saveRecap: RecapActions["saveRecap"],
): Promise<void> {
  if ($recappings.get()[key]?.kind === "working") return;
  if (outline === "") {
    $recappings.setKey(key, { kind: "failed", message: "Nothing was written that week." });
    return;
  }
  $recappings.setKey(key, { kind: "working" });
  try {
    const summary = await requestSummary(outline);
    if (!summary.ok) {
      console.error("Failed to recap the week", summary.error);
      $recappings.setKey(key, { kind: "failed", message: summary.error });
      return;
    }
    await saveRecap(weekStart, summary.value, new Date().toISOString());
    $recappings.setKey(key, undefined);
  } catch (failure) {
    console.error("Failed to recap the week", failure);
    $recappings.setKey(key, {
      kind: "failed",
      message: "Couldn't recap that week. Try again.",
    });
  }
}

async function requestSummary(outline: string): Promise<Result<string, string>> {
  try {
    const body: RecapRequest = { text: outline };
    // Without the token: the route doesn't need to know who asks.
    const response = await platform.server.fetch(new URL("ai/recap", platform.server.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return Err(
        response.status === 400
          ? "That week has too much written to recap in one go."
          : "The ai service couldn't recap that week. Try again in a moment.",
      );
    }
    return Ok(RecapReplySchema.parse(await response.json()).summary);
  } catch (error) {
    // What `fetch` rejects with when it gets no answer; a reply that doesn't fit is another error.
    if (error instanceof TypeError) return Err("Couldn't reach the ai service. Are you online?");
    throw error;
  }
}
