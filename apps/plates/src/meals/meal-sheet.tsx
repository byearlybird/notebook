import {
  Button,
  Card,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Sheet,
  Slider,
} from "@studio/ui";
import { save } from "@studio/app";
import { notificationFeedback, selectionFeedback } from "@tauri-apps/plugin-haptics";
import { useId, useState } from "react";
import { usePlatesSpace } from "../db";
import { iconOnSave } from "./choose-meal-icon";
import { EatenAtPicker } from "./eaten-at-picker";
import type { MealIconKey } from "./meal-icons";
import type { Meal } from "./meal-schema";
import { FULLNESS, fullnessLevel, HEALTH, healthLevel } from "./scales";
import { suggestNames } from "./timeline";

type MealTarget = { kind: "new" } | { kind: "edit"; meal: Meal };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: MealTarget;
  /** Increments with each opening, so each starts a fresh form */
  session: number;
  /** When this opening happened, which "now" means until a time is picked */
  openedAt: Date;
  /** For suggesting names already eaten */
  meals: readonly Meal[];
};

/**
 * Without `eatenAt` (an ISO timestamp), a new meal's time is now and an edited
 * one's is kept. `icon` is the name's icon when already known, or null when
 * the name needs one picked; without it an edited meal's icon is kept.
 */
type MealRatings = (
  | { kind: "meal"; name: string; fullness: number; health: number }
  | { kind: "snack"; name: string; health: number }
) & { eatenAt?: string; icon?: MealIconKey | null };

/**
 * Logs a meal or a snack, or edits or deletes one from the timeline: a name and
 * the ratings, fullness for a meal only, and when it was eaten if not now.
 */
export function MealSheet({ open, onOpenChange, target, session, openedAt, meals }: Props) {
  const editing = target.kind === "edit" ? target.meal : undefined;
  const loggedAt = editing ? new Date(editing.eatenAt) : undefined;
  // Held here rather than in the form, as the time sits on the title's line. Like the
  // form, it starts afresh with each opening. `now` is what a picked time is checked
  // against: taken afresh with each pick, so a time from after the sheet opened isn't
  // mistaken for one still to come.
  const fresh = { session, eatenAt: loggedAt, now: openedAt };
  const [when, setWhen] = useState(fresh);
  if (when.session !== session) setWhen(fresh);
  const { eatenAt, now } = when;
  const movedTo = eatenAt && eatenAt.getTime() !== loggedAt?.getTime() ? eatenAt : undefined;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      fullHeight
      title={target.kind === "new" ? "Log food" : "Edit food"}
      titleAccessory={
        <EatenAtPicker
          value={eatenAt}
          onChange={(value) => setWhen({ session, eatenAt: value, now: new Date() })}
          now={now}
          changed={movedTo !== undefined}
          onReset={editing ? undefined : () => setWhen({ ...when, eatenAt: undefined })}
        />
      }
    >
      <MealForm
        key={session}
        editing={editing}
        movedTo={movedTo}
        movedToFuture={movedTo !== undefined && movedTo > now}
        meals={meals}
        onDone={() => onOpenChange(false)}
      />
    </Sheet>
  );
}

function MealForm({
  editing,
  movedTo,
  movedToFuture,
  meals,
  onDone,
}: {
  editing: Meal | undefined;
  /** The picked time, when it differs from what the sheet opened with */
  movedTo: Date | undefined;
  /** Whether `movedTo` is still to come, which Save refuses */
  movedToFuture: boolean;
  meals: readonly Meal[];
  onDone: () => void;
}) {
  const space = usePlatesSpace();
  const [kind, setKind] = useState<Meal["kind"]>(editing?.kind ?? "meal");
  const [name, setName] = useState(editing?.name ?? "");
  // Kept while Snack is picked, so switching back finds it where it was
  const [fullness, setFullness] = useState<number>(
    editing?.kind === "meal" ? editing.fullness : FULLNESS.start,
  );
  const [health, setHealth] = useState<number>(editing?.health ?? HEALTH.start);
  const suggestions = suggestNames(meals, name);
  const trimmedName = name.trim();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <>
      <SegmentedControl
        aria-label="Meal or snack"
        intent="secondary"
        value={kind}
        onValueChange={(value) => setKind(value === "snack" ? "snack" : "meal")}
      >
        <SegmentedControlItem value="meal" className="flex-1">
          Meal
        </SegmentedControlItem>
        <SegmentedControlItem value="snack" className="flex-1">
          Snack
        </SegmentedControlItem>
      </SegmentedControl>
      <form
        className="flex grow flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmedName === "" || movedToFuture) return;
          const moved = movedTo && { eatenAt: movedTo.toISOString() };
          const icon = iconOnSave(meals, trimmedName, editing?.name);
          const rest = { ...moved, ...(icon !== undefined && { icon }) };
          const meal: MealRatings =
            kind === "meal"
              ? { kind, name: trimmedName, fullness, health, ...rest }
              : { kind, name: trimmedName, health, ...rest };
          // An update writes only what's given. A meal turned into a snack keeps
          // its old fullness in storage, as a patch can't clear a field; nothing
          // reads it, since a snack's type has no fullness.
          save(editing ? space.update("meals", editing.id, meal) : space.insert("meals", meal));
          void notificationFeedback("success");
          onDone();
        }}
      >
        <div className="flex flex-col gap-2">
          <Input
            aria-label="Name"
            placeholder={kind === "meal" ? "What did you eat?" : "What did you snack on?"}
            autoComplete="off"
            enterKeyHint="done"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {suggestions.length > 0 && (
            // The padding leaves room for a button's focus ring, which scrolling would clip
            <ul
              aria-label="Eaten before"
              className="-m-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]"
            >
              {suggestions.map((suggestion) => (
                <li key={suggestion} className="shrink-0">
                  <Button intent="secondary" size="sm" onClick={() => setName(suggestion)}>
                    {suggestion}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {kind === "meal" && (
          <Rating
            label="How full are you?"
            scale={FULLNESS}
            levelOf={fullnessLevel}
            value={fullness}
            onValueChange={setFullness}
          />
        )}
        <Rating
          label="How healthy was it?"
          scale={HEALTH}
          levelOf={(health) => healthLevel(kind, health)}
          value={health}
          onValueChange={setHealth}
        />

        {/* `mt-auto` pins the actions to the bottom of the full-height sheet */}
        <div className="mt-auto flex gap-3">
          {editing && (
            <Button intent="outline-danger" onClick={() => setConfirmingDelete(true)}>
              Delete
            </Button>
          )}
          <Button type="submit" className="flex-1" disabled={trimmedName === "" || movedToFuture}>
            Save
          </Button>
        </div>
      </form>
      {editing && (
        <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <DialogPopup>
            <DialogTitle>{editing.kind === "meal" ? "Delete meal?" : "Delete snack?"}</DialogTitle>
            <DialogDescription>
              {editing.name} will be deleted. This can't be undone.
            </DialogDescription>
            <DialogActions>
              <DialogCancel />
              <Button
                intent="danger"
                onClick={() => {
                  setConfirmingDelete(false);
                  save(space.delete("meals", editing.id));
                  onDone();
                }}
              >
                Delete
              </Button>
            </DialogActions>
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}

/** A rating's question, the chosen step's wording, and the slider with its target band */
function Rating({
  label,
  scale,
  levelOf,
  value,
  onValueChange,
}: {
  label: string;
  scale: { min: number; max: number; target: readonly [number, number] };
  levelOf: (value: number) => { name: string; detail: string };
  value: number;
  onValueChange: (value: number) => void;
}) {
  const labelId = useId();
  const level = levelOf(value);
  return (
    <Card className="gap-2 p-4">
      <span id={labelId} className="text-body font-semibold">
        {label}
      </span>
      {/* The slider reads its value and wording out itself */}
      <div aria-hidden="true" className="flex min-h-10 items-center gap-3">
        <span className="w-[2ch] shrink-0 text-title font-bold tabular-nums">{value}</span>
        <span className="flex flex-col text-label">
          <span className="font-semibold">{level.name}</span>
          {level.detail && <span className="text-text-muted">{level.detail}</span>}
        </span>
      </div>
      <Slider
        aria-labelledby={labelId}
        min={scale.min}
        max={scale.max}
        target={scale.target}
        value={value}
        onValueChange={(next) => {
          // A click on each new step, like a picker wheel's detents.
          if (next !== value) void selectionFeedback();
          onValueChange(next);
        }}
        getAriaValueText={(step) => `${step}, ${levelOf(step).name}`}
      />
    </Card>
  );
}

export type { MealTarget };
