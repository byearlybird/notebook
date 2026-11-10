import { BowlFoodIcon, LeafIcon } from "@phosphor-icons/react";
import { Chip } from "@studio/ui";
import type { Meal } from "./meal-schema";
import { fullnessTone, healthTone } from "./scales";

/** Its ratings, each toned by whether it's on target: fullness for a meal, then health */
export function RatingChips({ meal }: { meal: Meal }) {
  return (
    <span className="flex shrink-0 gap-1.5">
      {meal.kind === "meal" && (
        <Chip tone={fullnessTone(meal.fullness)} title="Fullness">
          <BowlFoodIcon weight="fill" aria-hidden="true" />
          <span className="sr-only">Fullness </span>
          {meal.fullness}
        </Chip>
      )}
      <Chip tone={healthTone(meal.health)} title="Health">
        <LeafIcon weight="fill" aria-hidden="true" />
        <span className="sr-only">Health </span>
        {meal.health}
      </Chip>
    </span>
  );
}
