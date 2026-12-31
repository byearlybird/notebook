import type { DayKey } from "../../utils/date";
import type { Content, SiblingPosition } from "./entry-model";
import type { NestingPlace } from "./entry-nesting";
import type { EntryID } from "./entry-schema";
import type { RichText } from "./rich-text";

/**
 * Live queries re-read only after a write commits, so views lay these over what is stored, and a
 * new row or a committed edit never blinks out. Typed text is laid over as text alone, so a task
 * ticked elsewhere while its row is open keeps showing ticked.
 */
export type UnsavedEntry =
  | { kind: "content"; id: EntryID; content: Content; filing?: Filing }
  | ({ kind: "text"; id: EntryID } & RichText);

type Filing = {
  date: DayKey;
  parentId: EntryID | null;
  position: SiblingPosition;
};

/** Without it, a key pressed before the write reads back would act on the row's old place. */
export type UnsavedMove = NestingPlace & { id: EntryID };
