import {
  BookOpenIcon,
  DropletIcon,
  FlowerIcon,
  FootprintsIcon,
  MoonIcon,
  Music2Icon,
  PencilIcon,
  PillIcon,
  PersonRunningIcon,
  SproutIcon,
  ToothbrushIcon,
  WeightIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { HabitIcon as HabitIconName } from "../libs/habits/habit-schema";

const ICONS = {
  book: BookOpenIcon,
  run: PersonRunningIcon,
  walk: FootprintsIcon,
  workout: WeightIcon,
  water: DropletIcon,
  pill: PillIcon,
  sleep: MoonIcon,
  meditate: FlowerIcon,
  write: PencilIcon,
  music: Music2Icon,
  teeth: ToothbrushIcon,
  plant: SproutIcon,
} as const satisfies Record<HabitIconName, LucideIcon>;

export function HabitIcon({ icon, done = false }: { icon: HabitIconName; done?: boolean }) {
  const Glyph = ICONS[icon];
  return <Glyph aria-hidden="true" className={done ? "text-accent-fill" : undefined} />;
}
