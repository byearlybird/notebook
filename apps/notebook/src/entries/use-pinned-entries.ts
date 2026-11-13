import { useLastRead, useLiveQuery } from "@studio/app";
import { useMemo } from "react";
import { compareRoots } from "./entry-queries";
import type { Entry } from "./entry-schema";
import { useNotebookSpace } from "./use-notebook";

/**
 * Every pinned entry as stored, oldest day first; undefined until first read.
 * Its own read, apart from Home's: it only lists the stored rows, so it never
 * confirms Home's unsaved ones away (see `useHomeEntries`).
 */
export function usePinnedEntries(): Entry[] | undefined {
  const read = useLiveQuery(
    useNotebookSpace(),
    (tx) => tx.query("entries", { where: { pinned: true } }),
    [],
  );
  const pinned = useLastRead(read);
  return useMemo(() => pinned?.toSorted(compareRoots), [pinned]);
}
