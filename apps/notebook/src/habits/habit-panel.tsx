import { ArchiveIcon } from "@phosphor-icons/react";
import { Button, Input, ToggleGroup, ToggleGroupItem } from "@studio/ui";
import { useState } from "react";
import { useHabitActions } from "../entries/use-notebook";
import { HabitIcon } from "./habit-icon";
import { useActiveHabits } from "./habit-queries";
import { HABIT_ICON_LABEL, HABIT_ICONS, MAX_ACTIVE_HABITS } from "./habit-schema";
import type { HabitIcon as HabitIconName } from "./habit-schema";

/**
 * The active habits, in the Habits tab's drawer: a list to archive them from
 * and, while there is room for another, a form to add one.
 */
export function HabitPanel() {
  const habits = useActiveHabits();
  const actions = useHabitActions();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<HabitIconName>(HABIT_ICONS[0]);
  const trimmedName = name.trim();

  return (
    <div className="flex flex-col gap-3">
      {habits.length > 0 && (
        <ul className="flex flex-col">
          {habits.map((habit) => (
            <li key={habit.id} className="flex items-center gap-2 text-body text-text">
              <span className="flex size-8 shrink-0 items-center justify-center text-text-muted [&>svg]:size-4">
                <HabitIcon icon={habit.icon} />
              </span>
              <span className="min-w-0 flex-1 truncate">{habit.name}</span>
              <Button
                intent="ghost"
                size="icon-sm"
                aria-label={`Archive ${habit.name}`}
                onClick={() => {
                  actions.archiveHabit(habit.id).catch((error: unknown) => {
                    console.error("Failed to archive habit", error);
                  });
                }}
              >
                <ArchiveIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {habits.length > 0 && (
        <p className="text-caption text-text-muted">
          Archiving keeps the days a habit was done. A habit never done is deleted.
        </p>
      )}
      {habits.length >= MAX_ACTIVE_HABITS ? (
        <p className="text-caption text-text-muted">
          Up to {MAX_ACTIVE_HABITS} habits at once. Archive one to add another.
        </p>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmedName) return;
            // Cleared only once saved, so a failed write keeps what was typed.
            actions.addHabit({ name: trimmedName, icon }).then(
              () => setName(""),
              (error: unknown) => console.error("Failed to add habit", error),
            );
          }}
        >
          <Input
            aria-label="New habit"
            placeholder="New habit"
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <ToggleGroup<HabitIconName>
            aria-label="Habit icon"
            className="flex-wrap"
            value={[icon]}
            onValueChange={([nextIcon]) => {
              // Pressing the chosen icon again empties the group; a habit always has an icon.
              if (nextIcon) setIcon(nextIcon);
            }}
          >
            {HABIT_ICONS.map((option) => (
              <ToggleGroupItem key={option} value={option} aria-label={HABIT_ICON_LABEL[option]}>
                <HabitIcon icon={option} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button type="submit" size="sm" intent="secondary" disabled={!trimmedName}>
            Add habit
          </Button>
        </form>
      )}
    </div>
  );
}
