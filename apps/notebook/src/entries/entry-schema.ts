import { z } from "zod";

const entryBaseSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  createdAt: z.iso.datetime(),
  date: z.iso.date(),
  period: z.enum(["day", "week"]),
  sortKey: z.string().min(1),
  parentId: z.uuid().nullable(),
});

const taskStatusSchema = z.enum(["incomplete", "complete"]);

/** The one entry shape shared by the app, collection, and CRDT hydration. */
export const entrySchema = z.discriminatedUnion("type", [
  entryBaseSchema.extend({ type: z.literal("note"), status: z.null() }),
  entryBaseSchema.extend({ type: z.literal("task"), status: taskStatusSchema }),
]);

export type Entry = z.output<typeof entrySchema>;
export type EntryType = Entry["type"];
export type EntryPeriod = Entry["period"];
