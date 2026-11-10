import { BowlFoodIcon, LeafIcon, SpinnerIcon } from "@phosphor-icons/react";
import { Chip, EmptyState } from "@studio/ui";
import { formatCalendarDate, formatRelativeDay } from "@studio/utils";
import { useMemo } from "react";
import type { Meal } from "./meal-schema";
import { MealThumbnail } from "./meal-thumbnail";
import { RatingChips } from "./rating-chips";
import { groupByDay } from "./timeline";
import { useToday } from "../use-today";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday", or the weekday and date (with the year once it's not this one) */
function formatDay(date: Date, now: Date) {
  return (
    formatRelativeDay(date, now) ?? formatCalendarDate(date, { month: "long", weekday: true, now })
  );
}

/** Every meal and snack, newest first, under a heading for each day with that day's averages */
export function TimelineView({
  meals,
  onOpen,
}: {
  /** Undefined while they load */
  meals: Meal[] | undefined;
  onOpen: (meal: Meal) => void;
}) {
  const today = useToday();
  const days = useMemo(() => groupByDay(meals ?? []), [meals]);

  if (!meals) return <SpinnerIcon className="mx-auto mt-30 animate-spin" />;
  if (meals.length === 0) {
    return (
      <EmptyState
        icon={BowlFoodIcon}
        title="No meals yet."
        detail="Tap + after you eat. It takes about five seconds."
      />
    );
  }

  return (
    <>
      {days.map((day) => (
        <section key={day.key} className="flex flex-col">
          <div className="flex items-baseline justify-between gap-4 border-b border-border pb-1.5">
            <h2 className="text-subhead">{formatDay(day.date, today)}</h2>
            <span className="flex items-center gap-3 text-caption text-text-muted tabular-nums">
              <span aria-hidden="true">AVG</span>
              {day.fullnessAverage !== null && (
                <span className="flex items-center gap-1" title="Average fullness">
                  <BowlFoodIcon weight="fill" aria-hidden="true" className="size-2.5" />
                  <span className="sr-only">Average fullness </span>
                  {day.fullnessAverage.toFixed(1)}
                </span>
              )}
              <span className="flex items-center gap-1" title="Average health">
                <LeafIcon weight="fill" aria-hidden="true" className="size-2.5" />
                <span className="sr-only">Average health </span>
                {day.healthAverage.toFixed(1)}
              </span>
            </span>
          </div>
          <ul className="flex flex-col divide-y divide-border border-b border-border">
            {day.meals.map((meal) => (
              <li key={meal.id}>
                <MealRow meal={meal} onOpen={() => onOpen(meal)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The thumbnail, the time over the name (marked if a snack), and the ratings; pressing it opens it to edit */
function MealRow({ meal, onOpen }: { meal: Meal; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-detail px-2 py-3 text-left transition-colors duration-150 outline-none hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-surface motion-reduce:transition-none"
    >
      <MealThumbnail icon={meal.icon} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-caption text-text-muted tabular-nums">
          {timeFormat.format(new Date(meal.eatenAt))}
        </span>
        <span className="flex items-center gap-2">
          <span className="font-medium wrap-anywhere">{meal.name}</span>
          {meal.kind === "snack" && <Chip tone="neutral">Snack</Chip>}
        </span>
      </span>
      <RatingChips meal={meal} />
    </button>
  );
}
