import * as z from "zod/mini";
import { DayKeySchema } from "../../utils/date";
import { IDSchema } from "../../utils/id";
import type { Stored } from "../collections";

export type EntryID = string;

const TASK_STATUSES = ["incomplete", "complete"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const common = {
  id: IDSchema,
  createdAt: z.string(),
  date: DayKeySchema,
  sortKey: z.string(),
  parentId: z.nullable(IDSchema),
  pinned: z.boolean(),
  collapsed: z.boolean(),
  text: z.string(),
};

export const EntrySchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("note"), status: z.null() }),
  z.object({ ...common, kind: z.literal("task"), status: z.enum(TASK_STATUSES) }),
]);

export type Entry = z.infer<typeof EntrySchema>;
export type EntryKind = Entry["kind"];

export type EntryCollections = Stored<{ entries: Entry }>;
