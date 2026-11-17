import { ArrowCounterClockwiseIcon, CaretLeftIcon, PlusIcon } from "@phosphor-icons/react";
import { save, useToday } from "@studio/app";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DrawerCloseButton,
  DrawerFooter,
  Field,
  FieldError,
  FieldLabel,
  Input,
  isCoarsePointer,
  ListRow,
  Sheet,
  Stat,
  ToggleGroup,
  ToggleGroupItem,
  useIsDesktop,
} from "@studio/ui";
import { absurd, formatCalendarDate, localDayFromKey, plural } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useState } from "react";
import { useHabitActions } from "../entries/use-notebook";
import { HabitIcon } from "./habit-icon";
import type { HabitSummary } from "./habit-queries";
import { HABIT_ICON_LABEL, HABIT_ICONS, habitNameKey, MAX_ACTIVE_HABITS } from "./habit-schema";
import type { HabitIcon as HabitIconName, HabitID } from "./habit-schema";
import { useHabitSummaries } from "./use-habits";

export type HabitScreen =
  | { readonly kind: "list" }
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly id: HabitID };

const LIST: HabitScreen = { kind: "list" };

/** A screen with the habit it edits looked up. */
type ShownScreen =
  | { readonly kind: "list" }
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly summary: HabitSummary };

/**
 * The Habits tab's drawer: the habits, active and archived, and a screen to add
 * one or edit one. Full height on a phone, so the icon picker and the actions
 * at its foot fit above the keyboard. Open while screen is set; the tab sets
 * it, so a habit's own drawer can open straight to editing it.
 */
export function HabitDrawer({
  screen,
  onScreenChange,
}: {
  screen: HabitScreen | undefined;
  onScreenChange: (screen: HabitScreen | undefined) => void;
}) {
  const isDesktop = useIsDesktop();
  const open = screen !== undefined;
  const summaries = useHabitSummaries(open);
  const showList = () => onScreenChange(LIST);
  const shown = showScreen(screen ?? LIST, summaries ?? []);

  return (
    <Sheet
      fullHeight
      open={open}
      onOpenChange={(next) => onScreenChange(next ? LIST : undefined)}
      title={screenTitle(shown)}
      titleDisplay={shown.kind === "list" ? "large" : "inline"}
      titleLeading={
        shown.kind === "list" ? null : (
          <Button intent="ghost" size="icon-sm" aria-label="Back to habits" onClick={showList}>
            <CaretLeftIcon />
          </Button>
        )
      }
    >
      {isDesktop ? <DrawerCloseButton /> : null}
      {/* Nothing until the first read, so the list doesn't show no habits first */}
      {summaries && (
        <Screen screen={shown} summaries={summaries} onOpen={onScreenChange} onDone={showList} />
      )}
    </Sheet>
  );
}

function showScreen(screen: HabitScreen, summaries: HabitSummary[]): ShownScreen {
  if (screen.kind !== "edit") return screen;
  const summary = summaries.find((s) => s.habit.id === screen.id);
  // A habit merged or deleted on another device while open falls back to the list.
  return summary ? { kind: "edit", summary } : { kind: "list" };
}

function screenTitle(screen: ShownScreen): string {
  switch (screen.kind) {
    case "list":
      return "Habits";
    case "new":
      return "New habit";
    case "edit":
      return screen.summary.habit.name;
    default:
      return absurd(screen);
  }
}

function Screen({
  screen,
  summaries,
  onOpen,
  onDone,
}: {
  screen: ShownScreen;
  summaries: HabitSummary[];
  onOpen: (screen: HabitScreen) => void;
  onDone: () => void;
}) {
  switch (screen.kind) {
    case "list":
      return <HabitList summaries={summaries} onOpen={onOpen} />;
    case "new":
      return <NewHabit summaries={summaries} onDone={onDone} />;
    case "edit":
      return (
        <EditHabit
          key={screen.summary.habit.id}
          summary={screen.summary}
          summaries={summaries}
          onDone={onDone}
        />
      );
    default:
      return absurd(screen);
  }
}

function HabitList({
  summaries,
  onOpen,
}: {
  summaries: HabitSummary[];
  onOpen: (screen: HabitScreen) => void;
}) {
  const active = summaries.filter((s) => !s.habit.archived);
  const archived = summaries.filter((s) => s.habit.archived);

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="active-habits" className="flex flex-col gap-2">
        <h3 id="active-habits" className={SECTION_HEADING}>
          Active · {active.length} of {MAX_ACTIVE_HABITS}
        </h3>
        <HabitRows summaries={active} onOpen={onOpen} />
        {active.length >= MAX_ACTIVE_HABITS ? (
          <p className="text-caption text-text-muted">
            Up to {MAX_ACTIVE_HABITS} habits at once. Archive one to add another.
          </p>
        ) : (
          <Button
            intent="secondary"
            size="sm"
            className="mt-2 self-start"
            onClick={() => onOpen({ kind: "new" })}
          >
            <PlusIcon aria-hidden="true" />
            New habit
          </Button>
        )}
      </section>

      {archived.length > 0 && (
        <section aria-labelledby="archived-habits" className="flex flex-col gap-2">
          <h3 id="archived-habits" className={SECTION_HEADING}>
            Archived
          </h3>
          <HabitRows summaries={archived} onOpen={onOpen} />
        </section>
      )}
    </div>
  );
}

const SECTION_HEADING = "font-display text-label font-medium text-text-muted";

function HabitRows({
  summaries,
  onOpen,
}: {
  summaries: HabitSummary[];
  onOpen: (screen: HabitScreen) => void;
}) {
  const today = useToday();
  if (summaries.length === 0) return null;
  return (
    <ul className="flex flex-col">
      {summaries.map((summary) => {
        const { habit } = summary;
        return (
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
              leading={
                <span
                  className={`flex size-10 items-center justify-center rounded-control [&>svg]:size-4 ${
                    habit.archived
                      ? "border border-dashed border-border-strong text-text-muted"
                      : "bg-surface-hover text-text"
                  }`}
                >
                  <HabitIcon icon={habit.icon} />
                </span>
              }
              title={habit.name}
              detail={habit.archived ? archivedMeta(summary, today) : activeMeta(summary, today)}
            />
          </li>
        );
      })}
    </ul>
  );
}

function shortDate(dayKey: DayKey, today: Date): string {
  return formatCalendarDate(localDayFromKey(dayKey), { now: today });
}

function activeMeta({ habit, doneDays }: HabitSummary, today: Date): string {
  const since = `since ${shortDate(habit.createdOn, today)}`;
  return doneDays === 0 ? `Not done yet · ${since}` : `${plural(doneDays, "day")} · ${since}`;
}

function archivedMeta({ doneDays, lastDoneOn }: HabitSummary, today: Date): string {
  if (!lastDoneOn) return plural(doneDays, "day");
  return `${plural(doneDays, "day")} · last done ${shortDate(lastDoneOn, today)}`;
}

/** The habit a name already belongs to, other than except. */
function habitNamed(
  summaries: HabitSummary[],
  name: string,
  except?: HabitID,
): HabitSummary | undefined {
  const key = habitNameKey(name);
  if (!key) return undefined;
  return summaries.find((s) => s.habit.id !== except && habitNameKey(s.habit.name) === key);
}

function NewHabit({ summaries, onDone }: { summaries: HabitSummary[]; onDone: () => void }) {
  const today = useToday();
  const actions = useHabitActions();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<HabitIconName>(HABIT_ICONS[0]);
  const trimmedName = name.trim();
  const match = habitNamed(summaries, name);
  const restoring = match?.habit.archived ? match : undefined;
  const taken = match && !match.habit.archived ? match : undefined;

  return (
    <form
      className="flex grow flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmedName || taken) return;
        // Left open only once saved, so a failed write keeps what was typed.
        save(actions.addHabit({ name: trimmedName, icon }).then(onDone));
      }}
    >
      <Field invalid={taken !== undefined}>
        <FieldLabel>Name</FieldLabel>
        <Input
          placeholder="Exercise"
          maxLength={60}
          // Not on touch, where the keyboard would cover the icons.
          autoFocus={!isCoarsePointer()}
          value={name}
          onChange={(event) => {
            const next = event.target.value;
            const nextMatch = habitNamed(summaries, next);
            // Typing an archived habit's name shows its icon, which can still be changed.
            if (nextMatch?.habit.archived && nextMatch.habit.id !== restoring?.habit.id) {
              setIcon(nextMatch.habit.icon);
            }
            setName(next);
          }}
        />
        {taken && <FieldError match>You're already tracking {taken.habit.name}.</FieldError>}
      </Field>

      {restoring && (
        <div className="flex gap-3 rounded-content border border-accent-border bg-surface-hover px-4 py-3.5">
          <ArrowCounterClockwiseIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-accent"
          />
          <div className="flex flex-col gap-0.5">
            <p className="font-medium text-text">You archived {restoring.habit.name}</p>
            <p className="text-caption text-text-muted">
              Adding it brings it back with its {plural(restoring.doneDays, "day")}
              {restoring.lastDoneOn ? `, last done ${shortDate(restoring.lastDoneOn, today)}` : ""}.
              From today it shows every day again.
            </p>
          </div>
        </div>
      )}

      <IconPicker icon={icon} onChange={setIcon} />

      <DrawerFooter>
        <Button type="submit" disabled={!trimmedName || taken !== undefined}>
          {restoring ? `Restore ${restoring.habit.name}` : "Add habit"}
        </Button>
      </DrawerFooter>
    </form>
  );
}

function EditHabit({
  summary,
  summaries,
  onDone,
}: {
  summary: HabitSummary;
  summaries: HabitSummary[];
  onDone: () => void;
}) {
  const today = useToday();
  const actions = useHabitActions();
  const { habit, doneDays, lastDoneOn } = summary;
  const [name, setName] = useState(habit.name);
  const [icon, setIcon] = useState<HabitIconName>(habit.icon);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const trimmedName = name.trim();
  const taken = habitNamed(summaries, name, habit.id);
  const canSave = trimmedName !== "" && taken === undefined;
  const changed = trimmedName !== habit.name || icon !== habit.icon;
  const limitReached = summaries.filter((s) => !s.habit.archived).length >= MAX_ACTIVE_HABITS;

  const saveChanges = () =>
    changed ? actions.updateHabit(habit.id, { name: trimmedName, icon }) : Promise.resolve();

  return (
    <form
      className="flex grow flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        save(saveChanges().then(onDone));
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Days done" value={doneDays} />
        {habit.archived ? (
          <Stat label="Last done" value={lastDoneOn ? shortDate(lastDoneOn, today) : "Never"} />
        ) : (
          <Stat label="Active since" value={shortDate(habit.createdOn, today)} />
        )}
      </div>

      <Field invalid={taken !== undefined}>
        <FieldLabel>Name</FieldLabel>
        <Input maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
        {taken && <FieldError match>Another habit is called {taken.habit.name}.</FieldError>}
      </Field>

      <IconPicker icon={icon} onChange={setIcon} />

      <DrawerFooter>
        {habit.archived ? (
          <>
            {limitReached && (
              <p className="text-center text-caption text-text-muted">
                {MAX_ACTIVE_HABITS} habits are active. Archive one to restore {habit.name}.
              </p>
            )}
            <div className="flex gap-3">
              <Button intent="outline-danger" onClick={() => setConfirmingDelete(true)}>
                Delete
              </Button>
              <Button type="submit" intent="secondary" disabled={!canSave}>
                Save
              </Button>
              <Button
                className="flex-1"
                disabled={limitReached || !canSave}
                onClick={() =>
                  save(
                    saveChanges()
                      .then(() => actions.restoreHabit(habit.id))
                      .then(onDone),
                  )
                }
              >
                Restore
              </Button>
            </div>
          </>
        ) : (
          <div className="flex gap-3">
            {/* archiveHabit deletes a habit never done, so the button says which it will do. */}
            <Button
              intent={doneDays === 0 ? "outline-danger" : "secondary"}
              onClick={() => save(actions.archiveHabit(habit.id).then(onDone))}
            >
              {doneDays === 0 ? "Delete" : "Archive"}
            </Button>
            <Button type="submit" className="flex-1" disabled={!canSave}>
              Save
            </Button>
          </div>
        )}
      </DrawerFooter>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogPopup>
          <DialogTitle>Delete {habit.name}?</DialogTitle>
          <DialogDescription>
            This removes {habit.name} and the {plural(doneDays, "day")} you did it, on this device
            and, if you sync, on your other devices. It can't be undone.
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
          // Pressing the chosen icon again empties the group; a habit always has an icon.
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
