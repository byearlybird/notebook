import { useState } from "react";

/**
 * A sheet opened on one item. The item is kept after the sheet closes, and
 * after it is removed, so the sheet can animate out with its content.
 */
function useSheetSelection<T>(find: (id: string) => T | undefined) {
  const [id, setId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const found = id === null ? undefined : find(id);
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);

  return {
    item: found ?? last,
    open,
    onOpenChange: setOpen,
    select: (nextId: string) => {
      setId(nextId);
      // Callers render the sheet only once there's an item, and a drawer that
      // mounts already open skips its entrance animation. Opening a frame later
      // lets the first selection mount it closed, then slide it in.
      requestAnimationFrame(() => setOpen(true));
    },
  };
}

export { useSheetSelection };
