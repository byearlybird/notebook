import { save } from "@studio/app";
import type { DayKey } from "@studio/utils";
import { useState } from "react";
import type { EntryID, EntryKind } from "@studio/notebook-core/entries/entry-schema";
import { useEntryActions } from "../entries/use-notebook";

/** An entry waiting on the date picker. */
export type DatePick = {
  /** The day the entry is filed under. */
  dayKey: DayKey;
  moveTo: (date: Date) => void;
  cancel: () => void;
};

/** The entry lists an editor can show: a day's, or Pinned's. */
export type EntryList = "day" | "pinned";

/** What the editors of the days, or of Pinned, share. */
export type ListEditing = {
  /** A row added with `+` opens as the kind last chosen, so a run of tasks stays tasks. */
  newKind: EntryKind;
  setNewKind: (kind: EntryKind) => void;
  /**
   * Opens the date picker for an entry filed under dayKey. The picker takes
   * focus from the row, so it is held here rather than by the row's toolbar.
   */
  pickDateFor: (id: EntryID, dayKey: DayKey) => void;
  datePick: DatePick | null;
};

export function useListEditing(): ListEditing {
  const { moveEntryToDay } = useEntryActions();
  const [newKind, setNewKind] = useState<EntryKind>("note");
  const [picking, setPicking] = useState<{ id: EntryID; dayKey: DayKey } | null>(null);

  const datePick: DatePick | null = picking && {
    dayKey: picking.dayKey,
    moveTo: (date) => {
      setPicking(null);
      save(moveEntryToDay(picking.id, date));
    },
    cancel: () => setPicking(null),
  };

  return {
    newKind,
    setNewKind,
    pickDateFor: (id, dayKey) => setPicking({ id, dayKey }),
    datePick,
  };
}
