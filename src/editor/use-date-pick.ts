import { useCallback, useState } from "react";
import type { DayKey } from "../utils/date";
import type { Entry, EntryID } from "../libs/entries/entry-schema";
import type { EntryCommand } from "../libs/entries/entry-commands";

export type DatePick = {
  dayKey: DayKey;
  moveTo: (date: Date) => void;
  cancel: () => void;
};

/**
 * Opening the picker takes focus from the row, which closes its toolbar, so the view holds the
 * picker rather than the toolbar, and the row is committed first.
 */
export function useDatePick(dispatch: (command: EntryCommand) => void): {
  datePick: DatePick | null;
  pickDateFor: (entry: Entry) => void;
} {
  const [picking, setPicking] = useState<{ id: EntryID; dayKey: DayKey } | null>(null);
  const datePick = picking && {
    dayKey: picking.dayKey,
    moveTo: (date: Date) => {
      setPicking(null);
      dispatch({ kind: "moveToDay", id: picking.id, date });
    },
    cancel: () => setPicking(null),
  };
  const pickDateFor = useCallback(
    (entry: Entry) => {
      dispatch({ kind: "commit" });
      setPicking({ id: entry.id, dayKey: entry.date });
    },
    [dispatch],
  );
  return { datePick, pickDateFor };
}
