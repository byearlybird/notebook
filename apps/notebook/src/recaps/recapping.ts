import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import type { RecapActions } from "./recap-actions.ts";
import { RecapRequestError, requestRecap } from "./recap-client.ts";

/** A recap under way or failed, for the week it was asked of; settled ones are dropped. */
export type Recapping =
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

// Module state, as extraction's is: the week's slot can scroll out of the
// window and unmount while the request is out, and the recap still lands.
const $recappings = atom<ReadonlyMap<string, Recapping>>(new Map());

function setRecapping(weekStart: string, recapping: Recapping | null): void {
  const next = new Map($recappings.get());
  if (recapping) next.set(weekStart, recapping);
  else next.delete(weekStart);
  $recappings.set(next);
}

/** The request for the week beginning weekStart, a `localDayKey`, if one is out or failed. */
export function useRecapping(weekStart: string): Recapping | undefined {
  return useStore($recappings).get(weekStart);
}

/**
 * Sends a week's outline to the ai service and saves the summary as the
 * week's recap. Only the outline leaves the device, and only on request. A
 * second request for the same week while one is under way is ignored.
 */
export async function recapWeek(
  weekStart: string,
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
    const summary = await requestRecap(outline);
    await saveRecap(weekStart, summary, new Date());
    setRecapping(weekStart, null);
  } catch (failure) {
    console.error("Failed to recap the week", failure);
    // A reply of the wrong shape, or a failed write, is a bug; the user can still try again.
    const message =
      failure instanceof RecapRequestError
        ? failure.message
        : "Couldn't recap that week. Try again.";
    setRecapping(weekStart, { kind: "failed", message });
  }
}
