import * as z from "zod/mini";
import { EntrySchema } from "../libs/entries/entry-schema";
import { HabitCompletionSchema, HabitSchema } from "../libs/habits/habit-schema";
import { RecapSchema } from "../libs/recaps/recap-schema";

/** Raise for any change an older app couldn't read. */
export const BACKUP_VERSION = 1;

export const NotebookBackupSchema = z.object({
  format: z.literal("notebook"),
  version: z.literal(BACKUP_VERSION),
  entries: z.array(EntrySchema),
  habits: z.array(HabitSchema),
  habitCompletions: z.array(HabitCompletionSchema),
  recaps: z.array(RecapSchema),
});
export type NotebookBackup = z.infer<typeof NotebookBackupSchema>;
