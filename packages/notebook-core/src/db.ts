import { collection } from "@byearlybird/starling-client";
import type { Client, Space } from "@byearlybird/starling-client";
import { calendarSchema } from "./calendars/calendar-schema";
import { entrySchema } from "./entries/entry-schema";
import { habitCompletionSchema, habitSchema } from "./habits/habit-schema";
import { recapSchema } from "./recaps/recap-schema";

/** The notebook's collections. Records are stored whole, keyed by their client-generated id. */
export const collections = {
  entries: collection({ schema: entrySchema, key: "id" }),
  habits: collection({ schema: habitSchema, key: "id" }),
  habitCompletions: collection({ schema: habitCompletionSchema, key: "id" }),
  recaps: collection({ schema: recapSchema, key: "id" }),
  calendars: collection({ schema: calendarSchema, key: "id" }),
};

export type NotebookSpace = Space<typeof collections>;
export type NotebookClient = Client<typeof collections>;
