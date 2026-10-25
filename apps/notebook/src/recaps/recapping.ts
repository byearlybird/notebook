import type { DayKey } from "@studio/utils";
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import type { RecapActions } from "./recap-actions";
import { AiRequestError, requestFromAi } from "../ai-service";
import { parseRecapResponse } from "./recap-schema";

/** A recap under way or failed, for the week it was asked of; settled ones are dropped. */
export type Recapping =
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

// Module state, as extraction's is: the week's slot can scroll out of the
// window and unmount while the request is out, and the recap still lands.
const $recappings = atom<ReadonlyMap<DayKey, Recapping>>(new Map());

function setRecapping(weekStart: DayKey, recapping: Recapping | null): void {
  const next = new Map($recappings.get());
  if (recapping) next.set(weekStart, recapping);
  else next.delete(weekStart);
  $recappings.set(next);
}

/** The request for the week beginning weekStart, if one is out or failed. */
export function useRecapping(weekStart: DayKey): Recapping | undefined {
  return useStore($recappings).get(weekStart);
}

/**
 * Sends a week's outline to the ai service and saves the summary as the
 * week's recap. Only the outline leaves the device, and only on request. A
 * second request for the same week while one is under way is ignored.
 */
export async function recapWeek(
  weekStart: DayKey,
  outline: string,
  saveRecap: RecapActions["saveRecap"],
): Promise<void> {
  if ($recappings.get().get(weekStart)?.kind === "working") return;
  if (outline === "") {
    setRecapping(weekStart, { kind: "failed", message: "Nothing was written that week." });
    return;
  }
  setRecapping(weekStart, { kind: "working" });
  try {
    const summary = await requestFromAi("recap", outline, parseRecapResponse, {
      refused: "That week has too much written to recap in one go.",
      failed: "The ai service couldn't recap that week. Try again in a moment.",
    });
    await saveRecap(weekStart, summary, new Date());
    setRecapping(weekStart, null);
  } catch (failure) {
    console.error("Failed to recap the week", failure);
    // A reply of the wrong shape, or a failed write, is a bug; the user can still try again.
    const message =
      failure instanceof AiRequestError ? failure.message : "Couldn't recap that week. Try again.";
    setRecapping(weekStart, { kind: "failed", message });
  }
}
