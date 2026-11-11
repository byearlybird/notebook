import type { DayKey } from "@studio/utils";
import { useCallback, useState } from "react";
import type { Entry, EntryID } from "../entries/entry-schema";
import type { EntryCommand } from "./entry-commands";

/** An entry waiting on the date picker. */
export type DatePick = {
  /** The day the entry is filed under. */
  dayKey: DayKey;
  moveTo: (date: Date) => void;
  cancel: () => void;
};

/**
 * The date picker's state for one editor, and how a row opens it. Opening the
 * picker takes focus from the row, which closes its toolbar, so the picker is
 * held by the view rather than the toolbar, and the row is committed first.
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
  // Stable, since it is passed to every day.
  const pickDateFor = useCallback(
    (entry: Entry) => {
      dispatch({ kind: "commit" });
      setPicking({ id: entry.id, dayKey: entry.date });
    },
    [dispatch],
  );
  return { datePick, pickDateFor };
}
