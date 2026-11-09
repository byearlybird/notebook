import { CheckIcon } from "@phosphor-icons/react";
import type { WeightUnit } from "../set-units";
import { useWorkoutsSpace } from "../db";
import { save, useDebouncedSave } from "@studio/app";
import type { WorkoutSet } from "./workout-schema";
import { Field, Input, ToggleButton } from "@studio/ui";

// Each write re-runs every live query over the sets, the timeline's whole history among them
const SAVE_DELAY_MS = 400;

type Props = {
  setId: WorkoutSet["id"];
  setIndex: number;
  reps: number;
  weight: number;
  weightUnit: WeightUnit;
  isComplete: boolean;
  onToggleComplete: (isComplete: boolean) => void;
};

function numberHandler(onValue: (value: number) => void) {
  return (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.currentTarget;
    if (value !== "" && !Number.isNaN(Number(value))) onValue(Number(value));
  };
}

/**
 * One logged set. Reps and weight save as you type, debounced, and flush when
 * the row goes away or the app goes to the background.
 */
export function SetRow({
  setId,
  setIndex,
  reps,
  weight,
  weightUnit,
  isComplete,
  onToggleComplete,
}: Props) {
  const space = useWorkoutsSpace();
  // One debounce per field, so typing in one doesn't drop a pending save of the other.
  // The row is keyed by its set, and the space stays open for the page's life.
  const saveReps = useDebouncedSave(
    (count: number) => save(space.update("workoutSets", setId, { count })),
    SAVE_DELAY_MS,
  );
  const saveWeight = useDebouncedSave(
    (weight: number) => save(space.update("workoutSets", setId, { weight })),
    SAVE_DELAY_MS,
  );

  const setNumber = setIndex + 1;

  return (
    <section className="flex items-center gap-3 py-2" aria-label={`Set ${setNumber}`}>
      <span className="w-5 shrink-0 font-semibold text-text-muted tabular-nums">{setNumber}</span>
      {/* Capped, so on a wide card the fields stay sized for a few digits;
          SetRowLabels caps its headings the same so they line up */}
      <Field className="max-w-28 flex-1" disabled={isComplete}>
        <Input
          aria-label="Reps"
          type="number"
          inputMode="numeric"
          min={0}
          defaultValue={reps}
          onChange={numberHandler(saveReps.call)}
        />
      </Field>
      <Field className="max-w-40 flex-1" disabled={isComplete}>
        <div className="flex items-center gap-2">
          <Input
            aria-label={`Weight (${weightUnit})`}
            type="number"
            inputMode="decimal"
            min={0}
            step={0.5}
            defaultValue={weight}
            onChange={numberHandler(saveWeight.call)}
          />
          <span aria-hidden="true" className="text-text-muted">
            {weightUnit}
          </span>
        </div>
      </Field>
      <ToggleButton
        className="ms-auto"
        intent="primary"
        aria-label={`Set ${setNumber} complete`}
        pressed={isComplete}
        onPressedChange={onToggleComplete}
      >
        <CheckIcon />
      </ToggleButton>
    </section>
  );
}

/** Column headings over a run of set rows, lined up with the values; each field carries its own label */
export function SetRowLabels() {
  return (
    <div aria-hidden="true" className="flex gap-3 pb-2 text-label font-medium text-text-muted">
      <span className="w-5 shrink-0">Set</span>
      <span className="max-w-28 flex-1 ps-4">Reps</span>
      <span className="max-w-40 flex-1 ps-4">Weight</span>
      <span className="ms-auto w-10 shrink-0 text-center">Done</span>
    </div>
  );
}
