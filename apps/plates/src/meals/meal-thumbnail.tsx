import { MEAL_ICONS, shownIconKey } from "./meal-icons";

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
