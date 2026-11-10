import { MEAL_ICONS, shownIconKey } from "./meal-icons";

/**
 * Holds the photo's place on every row, so names share one left edge: the
 * icon picked for the meal's name, or a plain fork and knife until there is one.
 */
export function MealThumbnail({ icon }: { icon: string | null | undefined }) {
  const Icon = MEAL_ICONS[shownIconKey(icon)];
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-detail bg-surface-hover text-text-muted"
    >
      <Icon weight="duotone" className="size-6" />
    </span>
  );
}
