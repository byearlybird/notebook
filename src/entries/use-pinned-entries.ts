import { useMemo } from "react";
import { useLastRead } from "../shared/use-last-read";
import { compareRoots } from "../libs/entries/entry-queries";
import type { Entry } from "../libs/entries/entry-schema";
import { useNotebookQuery } from "../use-notebook";

/** Never confirms unsaved entries away; see `useHomeEntries`. */
export function usePinnedEntries(): Entry[] | undefined {
  const read = useNotebookQuery("pinnedEntries", []);
  const pinned = useLastRead(read);
  return useMemo(() => pinned?.toSorted(compareRoots), [pinned]);
}
