import {
  Button,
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
import { useId, useState } from "react";
import { usePlatesSpace } from "../db";
import { iconOnSave } from "./choose-meal-icon";
import { deleteMeal, logMeal, updateMeal } from "./meal-mutations";
import type { MealRatings } from "./meal-mutations";
import { EatenAtPicker } from "./eaten-at-picker";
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
  /** For suggesting names already eaten */
  meals: readonly Meal[];
};

type Kind = Meal["kind"];

/**
 * Logs a meal or a snack, or edits or deletes one from the timeline: a name and
 * the ratings, fullness for a meal only, and when it was eaten if not now.
 */
export function MealSheet({ open, onOpenChange, target, session, meals }: Props) {
  const startKind = target.kind === "edit" ? target.meal.kind : "meal";
  // Held here rather than in the form, as its toggle sits on the title's line. Like
  // the form, it starts afresh with each opening.
  const [kind, setKind] = useState<Kind>(startKind);
  const [kindSession, setKindSession] = useState(session);
  if (kindSession !== session) {
    setKindSession(session);
    setKind(startKind);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={target.kind === "new" ? "Log food" : "Edit food"}
      titleAccessory={
        <SegmentedControl
          aria-label="Meal or snack"
          intent="secondary"
          value={kind}
          onValueChange={(value) => setKind(value === "snack" ? "snack" : "meal")}
        >
          <SegmentedControlItem value="meal">Meal</SegmentedControlItem>
          <SegmentedControlItem value="snack">Snack</SegmentedControlItem>
        </SegmentedControl>
      }
    >
      <MealForm
        key={session}
        target={target}
        kind={kind}
        meals={meals}
        onDone={() => onOpenChange(false)}
      />
    </Sheet>
  );
}

function MealForm({
  target,
  kind,
  meals,
  onDone,
}: {
  target: MealTarget;
  kind: Kind;
  meals: readonly Meal[];
  onDone: () => void;
}) {
  const space = usePlatesSpace();
  const editing = target.kind === "edit" ? target.meal : undefined;
  const [name, setName] = useState(editing?.name ?? "");
  // Kept while Snack is picked, so switching back finds it where it was
  const [fullness, setFullness] = useState<number>(
    editing?.kind === "meal" ? editing.fullness : FULLNESS.start,
  );
  const [health, setHealth] = useState<number>(editing?.health ?? HEALTH.start);
  const suggestions = suggestNames(meals, name);
  const trimmedName = name.trim();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // What a picked time is checked against: taken afresh with each pick, so a
  // time from after the sheet opened isn't mistaken for one still to come
  const [now, setNow] = useState(() => new Date());
  const loggedAt = editing ? new Date(editing.eatenAt) : undefined;
  const [eatenAt, setEatenAt] = useState(loggedAt);
  const movedTo = eatenAt && eatenAt.getTime() !== loggedAt?.getTime() ? eatenAt : undefined;
  const movedToFuture = movedTo !== undefined && movedTo > now;

  return (
    <>
      <EatenAtPicker
        value={eatenAt}
        onChange={(value) => {
          setNow(new Date());
          setEatenAt(value);
        }}
        now={now}
        changed={movedTo !== undefined}
        onReset={editing ? undefined : () => setEatenAt(undefined)}
      />
      <form
        className="flex flex-col gap-6"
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
          save(editing ? updateMeal(space, editing.id, meal) : logMeal(space, meal));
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

        <div className="flex gap-3">
          {editing && (
            <Button intent="ghost-danger" onClick={() => setConfirmingDelete(true)}>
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
                  save(deleteMeal(space, editing.id));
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

/** A rating's question, its target, the chosen step's wording, and the slider */
function Rating({
  label,
  scale,
  levelOf,
  value,
  onValueChange,
}: {
  label: string;
  scale: { min: number; max: number; target: readonly [number, number]; targetText: string };
  levelOf: (value: number) => { name: string; detail: string };
  value: number;
  onValueChange: (value: number) => void;
}) {
  const labelId = useId();
  const level = levelOf(value);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <span id={labelId} className="text-body font-semibold">
          {label}
        </span>
        <span className="text-caption text-text-muted">Aim for {scale.targetText}</span>
      </div>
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
        onValueChange={onValueChange}
        getAriaValueText={(step) => `${step}, ${levelOf(step).name}`}
      />
    </div>
  );
}

export type { MealTarget };
