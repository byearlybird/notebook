import { useLastRead } from "@studio/app";
import { useState } from "react";

/**
 * A sheet opened on one item. The item is kept after the sheet closes, and
 * after it is removed, so the sheet can animate out with its content.
 */
function useSheetSelection<ID extends string, T>(find: (id: ID) => T | undefined) {
  const [id, setId] = useState<ID | null>(null);
  const [open, setOpen] = useState(false);
  const item = useLastRead(id === null ? undefined : find(id));

  return {
    item,
    open,
    onOpenChange: setOpen,
    select: (nextId: ID) => {
      setId(nextId);
      // Callers render the sheet only once there's an item, and a drawer that
      // mounts already open skips its entrance animation. Opening a frame later
      // lets the first selection mount it closed, then slide it in.
      requestAnimationFrame(() => setOpen(true));
    },
  };
}

export { useSheetSelection };
