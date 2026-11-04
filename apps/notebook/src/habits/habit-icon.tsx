import {
  BookOpenIcon,
  DropletIcon,
  Flower2Icon,
  FootprintsIcon,
  MoonIcon,
  MusicIcon,
  PencilIcon,
  PillIcon,
  SportShoeIcon,
  SproutIcon,
  ToothbrushIcon,
  WeightTildeIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { HabitIcon as HabitIconName } from "@studio/notebook-core/habits/habit-schema";

const ICONS = {
  book: BookOpenIcon,
  run: SportShoeIcon,
  walk: FootprintsIcon,
  workout: WeightTildeIcon,
  water: DropletIcon,
  pill: PillIcon,
  sleep: MoonIcon,
  meditate: Flower2Icon,
  write: PencilIcon,
  music: MusicIcon,
  teeth: ToothbrushIcon,
  plant: SproutIcon,
} as const satisfies Record<HabitIconName, LucideIcon>;

/**
 * In the accent once the habit is done, so done and not done read apart at a
 * glance. Lucide has no solid style to fill it with.
 */
export function HabitIcon({ icon, done = false }: { icon: HabitIconName; done?: boolean }) {
  const Glyph = ICONS[icon];
  return <Glyph aria-hidden="true" className={done ? "text-accent-fill" : undefined} />;
}
