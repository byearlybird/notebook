import { CaretLeftIcon, PlusIcon } from "@phosphor-icons/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  isCoarsePointer,
  ListRow,
  ListRowContent,
  ListRowLeading,
  ListRowTitle,
  Sheet,
  SheetBar,
  SheetCloseButton,
  SheetFooter,
  SheetHeader,
  SheetPopup,
  ToggleGroup,
  ToggleGroupItem,
  useIsDesktop,
} from "@byearlybird/ui";
import { useState } from "react";
import { save } from "../shared/save";
import { absurd } from "../utils/result";
import { useHabitActions, useNotebookQuery } from "../use-notebook";
import { HabitIcon } from "./habit-icon";
import { HABIT_ICON_LABEL, HABIT_ICONS } from "../libs/habits/habit-schema";
import type { Habit, HabitIcon as HabitIconName, HabitID } from "../libs/habits/habit-schema";

type HabitScreen =
  | { readonly kind: "list" }
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly id: HabitID };

const LIST: HabitScreen = { kind: "list" };

type ShownScreen =
  | { readonly kind: "list" }
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly habit: Habit };

export function HabitSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const isDesktop = useIsDesktop();
  const [screen, setScreen] = useState<HabitScreen>(LIST);
  const habits = useNotebookQuery("habits", open ? [] : null);
  const showList = () => setScreen(LIST);
  const shown = showScreen(screen, habits ?? []);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) showList();
        onOpenChange(next);
      }}
    >
      <SheetPopup size="tall">
        {shown.kind === "list" ? (
          <SheetHeader title={screenTitle(shown)} />
        ) : (
          <SheetBar title={screenTitle(shown)}>
            <Button intent="ghost" size="icon-sm" aria-label="Back to habits" onClick={showList}>
              <CaretLeftIcon />
            </Button>
          </SheetBar>
        )}
        {isDesktop ? <SheetCloseButton /> : null}
        {habits && <Screen screen={shown} habits={habits} onOpen={setScreen} onDone={showList} />}
      </SheetPopup>
    </Sheet>
  );
}

function showScreen(screen: HabitScreen, habits: Habit[]): ShownScreen {
  if (screen.kind !== "edit") return screen;
  const habit = habits.find((h) => h.id === screen.id);
  return habit ? { kind: "edit", habit } : { kind: "list" };
}

function screenTitle(screen: ShownScreen): string {
  switch (screen.kind) {
    case "list":
      return "Habits";
    case "new":
      return "New habit";
    case "edit":
      return screen.habit.name;
    default:
      return absurd(screen);
  }
}

function Screen({
  screen,
  habits,
  onOpen,
  onDone,
}: {
  screen: ShownScreen;
  habits: Habit[];
  onOpen: (screen: HabitScreen) => void;
  onDone: () => void;
}) {
  switch (screen.kind) {
    case "list":
      return <HabitList habits={habits} onOpen={onOpen} />;
    case "new":
      return <HabitForm onDone={onDone} />;
    case "edit":
      return <HabitForm key={screen.habit.id} habit={screen.habit} onDone={onDone} />;
    default:
      return absurd(screen);
  }
}

function HabitList({ habits, onOpen }: { habits: Habit[]; onOpen: (screen: HabitScreen) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {habits.length > 0 && (
        <ul className="flex flex-col">
          {habits.map((habit) => (
            <li key={habit.id}>
              <ListRow
                ground="surface"
                render={
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => onOpen({ kind: "edit", id: habit.id })}
                  />
                }
              >
                <ListRowLeading className="flex size-10 items-center justify-center rounded-control bg-surface-hover text-text [&>svg]:size-4">
                  <HabitIcon icon={habit.icon} />
                </ListRowLeading>
                <ListRowContent>
                  <ListRowTitle>{habit.name}</ListRowTitle>
                </ListRowContent>
              </ListRow>
            </li>
          ))}
        </ul>
      )}
      <Button
        intent="secondary"
        size="sm"
        className="mt-2 self-start"
        onClick={() => onOpen({ kind: "new" })}
      >
        <PlusIcon aria-hidden="true" />
        New habit
      </Button>
    </div>
  );
}

function HabitForm({ habit, onDone }: { habit?: Habit; onDone: () => void }) {
  const actions = useHabitActions();
  const [name, setName] = useState(habit?.name ?? "");
  const [icon, setIcon] = useState<HabitIconName>(habit?.icon ?? HABIT_ICONS[0]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const trimmedName = name.trim();

  const write = () => {
    if (!habit) return actions.addHabit({ name: trimmedName, icon });
    if (trimmedName === habit.name && icon === habit.icon) return Promise.resolve();
    return actions.updateHabit(habit.id, { name: trimmedName, icon });
  };

  return (
    <form
      className="flex grow flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmedName) return;
        save(write().then(onDone));
      }}
    >
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input
          placeholder="Exercise"
          maxLength={60}
          // Not on touch, where the keyboard would cover the icons.
          autoFocus={!habit && !isCoarsePointer()}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      <IconPicker icon={icon} onChange={setIcon} />

      <SheetFooter>
        {habit ? (
          <div className="flex gap-3">
            <Button intent="outline-danger" onClick={() => setConfirmingDelete(true)}>
              Delete
            </Button>
            <Button type="submit" className="flex-1" disabled={!trimmedName}>
              Save
            </Button>
          </div>
        ) : (
          <Button type="submit" disabled={!trimmedName}>
            Add habit
          </Button>
        )}
      </SheetFooter>

      {habit && (
        <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <DialogPopup>
            <DialogTitle>Delete {habit.name}?</DialogTitle>
            <DialogDescription>
              This removes {habit.name} and every day you did it, on this device and, if you sync,
              on your other devices. It can't be undone.
            </DialogDescription>
            <DialogActions>
              <DialogCancel />
              <Button
                intent="danger"
                onClick={() => save(actions.deleteHabit(habit.id).then(onDone))}
              >
                Delete habit
              </Button>
            </DialogActions>
          </DialogPopup>
        </Dialog>
      )}
    </form>
  );
}

function IconPicker({
  icon,
  onChange,
}: {
  icon: HabitIconName;
  onChange: (icon: HabitIconName) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span id="habit-icon-label" className="text-label font-medium text-text">
        Icon
      </span>
      <ToggleGroup<HabitIconName>
        aria-labelledby="habit-icon-label"
        className="flex-wrap gap-2"
        value={[icon]}
        onValueChange={([nextIcon]) => {
          if (nextIcon) onChange(nextIcon);
        }}
      >
        {HABIT_ICONS.map((option) => (
          <ToggleGroupItem key={option} value={option} aria-label={HABIT_ICON_LABEL[option]}>
            <HabitIcon icon={option} />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
