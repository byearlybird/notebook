import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { absurd, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** A category's ID, made by the device that created the category. */
export type CategoryID = Branded<string, "CategoryID">;

const newCategoryID = (): CategoryID => crypto.randomUUID() as CategoryID;

/**
 * The budget's two fixed sections, in place of groups a person would have to
 * manage: money to spend this month, and money set aside for something later.
 * Both follow the same rule (`budgetMonth`); the split is only how they're shown.
 */
export const HORIZONS = ["now", "later"] as const;
export type Horizon = (typeof HORIZONS)[number];

/**
 * Something money is set aside for. Categories are hidden, never deleted,
 * since transactions and assignments refer to them and a deleted ID can never
 * be reused.
 */
export const categorySchema = s.object({
  id: s.default(s.string<CategoryID>(), newCategoryID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  name: s.string(),
  horizon: s.enum(HORIZONS),
  hidden: s.default(s.boolean(), () => false),
});
export type Category = Infer<typeof categorySchema>;

export function parseCategoryID(value: unknown): Result<CategoryID, ParseError> {
  return parseID<CategoryID>(value, "category ID");
}

/** Categories by name, ignoring case. */
export function sortCategories(categories: readonly Category[]): Category[] {
  return categories.toSorted((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
  );
}

/**
 * The section a category shows in. A newer app version may add a section this
 * one doesn't know; such a category shows under For now rather than nowhere.
 */
export function horizonOf(category: Category): Horizon {
  return (HORIZONS as readonly string[]).includes(category.horizon) ? category.horizon : "now";
}

export function horizonLabel(horizon: Horizon): string {
  switch (horizon) {
    case "now":
      return "For now";
    case "later":
      return "For later";
    default:
      return absurd(horizon);
  }
}
