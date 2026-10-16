import type { WeightUnit } from "$lib/db/schema/common";
import { Field, Input, ToggleButton } from "@studio/ui";
import { CheckIcon } from "@phosphor-icons/react";

type Props = {
  setIndex: number;
  reps: number;
  weight: number;
  weightUnit: WeightUnit;
  isComplete: boolean;
  onToggleComplete: (isComplete: boolean) => void;
  onRepsChange: (reps: number) => void;
  onWeightChange: (weight: number) => void;
};

function numberHandler(onValue: (value: number) => void) {
  return (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.currentTarget;
    if (value !== "" && !Number.isNaN(Number(value))) onValue(Number(value));
  };
}

export function SetRow({
  setIndex,
  reps,
  weight,
  weightUnit,
  isComplete,
  onToggleComplete,
  onRepsChange,
  onWeightChange,
}: Props) {
  const setNumber = setIndex + 1;

  return (
    <section className="flex items-center gap-3 py-2" aria-label={`Set ${setNumber}`}>
      <span className="w-5 shrink-0 font-semibold text-text-muted tabular-nums">{setNumber}</span>
      <Field className="flex-1" disabled={isComplete}>
        <Input
          aria-label="Reps"
          type="number"
          inputMode="numeric"
          min={0}
          defaultValue={reps}
          onChange={numberHandler(onRepsChange)}
        />
      </Field>
      <Field className="flex-1" disabled={isComplete}>
        <div className="flex items-center gap-2">
          <Input
            aria-label={`Weight (${weightUnit})`}
            type="number"
            inputMode="decimal"
            min={0}
            step={0.5}
            defaultValue={weight}
            onChange={numberHandler(onWeightChange)}
          />
          <span aria-hidden="true" className="text-text-muted">
            {weightUnit}
          </span>
        </div>
      </Field>
      <ToggleButton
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
    <div
      aria-hidden="true"
      className="flex gap-3 pb-2 font-display text-label font-medium text-text-muted"
    >
      <span className="w-5 shrink-0">Set</span>
      <span className="flex-1 ps-4">Reps</span>
      <span className="flex-1 ps-4">Weight</span>
      <span className="w-10 shrink-0 text-center">Done</span>
    </div>
  );
}
