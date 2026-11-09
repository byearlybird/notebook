import {
  BookOpenIcon,
  DropIcon,
  FlowerLotusIcon,
  FootprintsIcon,
  MoonIcon,
  MusicNoteIcon,
  PencilSimpleIcon,
  PillIcon,
  PersonSimpleRunIcon,
  PlantIcon,
  ToothIcon,
  BarbellIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import type { HabitIcon as HabitIconName } from "@studio/notebook-core/habits/habit-schema";

const ICONS = {
  book: BookOpenIcon,
  run: PersonSimpleRunIcon,
  walk: FootprintsIcon,
  workout: BarbellIcon,
  water: DropIcon,
  pill: PillIcon,
  sleep: MoonIcon,
  meditate: FlowerLotusIcon,
  write: PencilSimpleIcon,
  music: MusicNoteIcon,
  teeth: ToothIcon,
  plant: PlantIcon,
} as const satisfies Record<HabitIconName, Icon>;

/** Filled in the accent once the habit is done, so done and not done read apart at a glance. */
export function HabitIcon({ icon, done = false }: { icon: HabitIconName; done?: boolean }) {
  const Glyph = ICONS[icon];
  return done ? (
    <Glyph aria-hidden="true" weight="fill" className="text-accent-fill" />
  ) : (
    <Glyph aria-hidden="true" />
  );
}
