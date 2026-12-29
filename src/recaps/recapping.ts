import { useStore } from "@nanostores/react";
import { map } from "nanostores";
import { createApiClient, ORPCError } from "../api-client";
import { Err, Ok } from "../utils/result";
import { localDayKey } from "../utils/date";
import type { DayKey } from "../utils/date";
import type { Result } from "../utils/result";
import { notebookServer } from "../client";
import type { EntryDay } from "../libs/entries/entry-model";
import { ownerOf } from "../notebooks/all-notebooks";
import { useNotebooks } from "../notebooks/use-notebooks";
import { useRecapActions } from "../use-notebook";
import type { HabitLane } from "../libs/habits/habit-lanes";
import type { RecapActions } from "../libs/recaps/recap-actions";
import { weekOutline } from "../libs/recaps/recap-week";

// Without the token: the route doesn't need to know who asks.
const api = createApiClient(notebookServer.url, notebookServer.fetch);

export type Recapping =
  { readonly kind: "working" } | { readonly kind: "failed"; readonly message: string };

// Module state, since the week's slot can scroll out of the window and unmount while the request is
// out, and the recap still lands. Keyed by notebook as
// well as week, since switching notebooks keeps the page.
const $recappings = map<Partial<Record<string, Recapping>>>({});

export function useRecapRequest(
  weekStart: Date,
  days: readonly EntryDay[],
  lanes: readonly HabitLane[],
): { recapping: Recapping | undefined; request: () => void } {
  const weekKey = localDayKey(weekStart);
  const { target, open } = useNotebooks();
  const key = `${ownerOf(target)}:${open.id}:${weekKey}`;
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
    return Ok((await api.ai.recap({ text: outline })).summary);
  } catch (error) {
    if (error instanceof ORPCError) {
      return Err(
        error.status === 400
          ? "That week has too much written to recap in one go."
          : "The ai service couldn't recap that week. Try again in a moment.",
      );
    }
    // What `fetch` rejects with when it gets no answer; a reply that doesn't fit is another error.
    if (error instanceof TypeError) return Err("Couldn't reach the ai service. Are you online?");
    throw error;
  }
}
