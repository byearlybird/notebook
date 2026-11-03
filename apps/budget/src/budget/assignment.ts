import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import type { Branded } from "@studio/utils";
import type { CategoryID } from "../categories/category";
import type { MonthKey } from "../month";

/** `<month>:<category ID>`: one assignment per category per month, so each device finds the same record. */
export type AssignmentID = Branded<string, "AssignmentID">;

export const assignmentID = (month: MonthKey, categoryId: CategoryID): AssignmentID =>
  `${month}:${categoryId}` as AssignmentID;

/**
 * How much a category was given in a month. Its ID follows from the month and
 * category, so there is never more than one. Assignments are never deleted,
 * since a deleted ID can never be inserted again: clearing one sets it to 0.
 *
 * The amount is absent from the create, and set or added to after it
 * (`actions.ts`): two devices that each find no assignment both create one
 * under the same ID, and the create that comes second is dropped, so it must
 * carry nothing the other lacks. Typing an amount sets it; moving money adds
 * to it, so moves made on two devices at once all count.
 */
export const assignmentSchema = s.object({
  id: s.string<AssignmentID>(),
  month: s.string<MonthKey>(),
  categoryId: s.string<CategoryID>(),
  amountMilli: s.optional(s.number()),
});
export type Assignment = Infer<typeof assignmentSchema>;

/** The amount assigned, which is 0 until one is set. */
export const assignedAmount = (assignment: Assignment | undefined): number =>
  assignment?.amountMilli ?? 0;
