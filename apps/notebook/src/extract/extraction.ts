import { useAtom } from "@studio/app";
import { atom } from "@studio/utils";
import { contentOfKind } from "@studio/notebook-core/entries/entry-model";
import type { Content } from "@studio/notebook-core/entries/entry-model";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { AiRequestError, requestFromAi } from "../ai-service";
import { parseExtractResponse } from "./extract-schema";

/** An extraction under way or failed, for the entry it was asked of; settled ones are dropped. */
export type Extraction =
  | { readonly kind: "working" }
  | { readonly kind: "failed"; readonly message: string };

// Module state rather than component state: the toolbar that started an
// extraction unmounts as soon as editing moves on, and the result still lands.
const $extractions = atom<ReadonlyMap<EntryID, Extraction>>(new Map());

function setExtraction(entryId: EntryID, extraction: Extraction | null): void {
  const next = new Map($extractions.get());
  if (extraction) next.set(entryId, extraction);
  else next.delete(entryId);
  $extractions.set(next);
}

export function useExtraction(entryId: EntryID): Extraction | undefined {
  return useAtom($extractions).get(entryId);
}

/**
 * Sends text to the ai service and files the key points, tasks and moods it finds under
 * the entry. Only this entry's text leaves the device, and only on request.
 * A second request for the same entry while one is under way is ignored.
 */
export async function extractInto(
  entryId: EntryID,
  text: string,
  appendChildren: (parentId: EntryID, contents: Content[]) => Promise<void>,
): Promise<void> {
  if ($extractions.get().get(entryId)?.kind === "working") return;
  setExtraction(entryId, { kind: "working" });
  try {
    const items = await requestFromAi("extract", text, parseExtractResponse, {
      refused: "That text couldn't be sent: it may be too long.",
      failed: "The ai service couldn't read that text. Try again in a moment.",
    });
    const contents = items
      .filter((item) => item.text.trim() !== "")
      .map((item) => contentOfKind(item.kind, item.text));
    if (contents.length > 0) await appendChildren(entryId, contents);
    setExtraction(entryId, null);
  } catch (failure) {
    console.error("Failed to pull out key points, tasks and moods", failure);
    // A reply of the wrong shape, or a failed write, is a bug; the user can still try again.
    const message =
      failure instanceof AiRequestError
        ? failure.message
        : "Couldn't pull out key points, tasks and moods. Try again.";
    setExtraction(entryId, { kind: "failed", message });
  }
}
