import { Button, Field, FieldLabel, Input, Sheet } from "@studio/ui";
import { TrashIcon } from "@phosphor-icons/react";
import { InstructionsList } from "../exercises/instructions-list";
import { SelectField } from "../page/select-field";
import { WeightUnitSelect } from "../settings/weight-unit-select";
import type { RoutineExercise } from "./routine-schema";

const range = (count: number) =>
  Array.from({ length: count }, (_, idx) => ({
    label: String(idx + 1),
    value: String(idx + 1),
  }));

const setOptions = range(10);
const repOptions = range(30);

/** The fields of a routine's exercise the drawer edits, one at a time. */
type Plan = Pick<RoutineExercise, "weight" | "weightUnit" | "sets" | "count">;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercise: RoutineExercise;
  instructions?: string[];
  /** Each edit, with the one field it changed */
  onChange: (changes: Partial<Plan>) => void;
  onRemove: () => void;
};

/** Edits the plan for one of a routine's exercises: its weight, sets and reps. */
export function ExerciseDrawer({
  open,
  onOpenChange,
  exercise,
  instructions,
  onChange,
  onRemove,
}: Props) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={exercise.name}
      footer={
        <Button intent="ghost-danger" className="flex-1" onClick={onRemove}>
          <TrashIcon />
          Remove from routine
        </Button>
      }
    >
      <div className="flex items-end gap-3">
        <Field className="flex-1">
          <FieldLabel>Weight</FieldLabel>
          <Input
            type="number"
            min={0}
            step={0.5}
            inputMode="decimal"
            defaultValue={exercise.weight}
            onChange={(event) => {
              // A cleared or half-typed field reads "", which Number() takes as 0
              const { value } = event.currentTarget;
              if (value !== "" && !Number.isNaN(Number(value))) onChange({ weight: Number(value) });
            }}
          />
        </Field>
        <WeightUnitSelect
          className="w-28"
          label="Unit"
          value={exercise.weightUnit}
          onValueChange={(weightUnit) => onChange({ weightUnit })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Sets"
          items={setOptions}
          value={String(exercise.sets)}
          onValueChange={(value) => onChange({ sets: Number(value) })}
        />
        <SelectField
          label="Reps"
          items={repOptions}
          value={String(exercise.count)}
          onValueChange={(value) => onChange({ count: Number(value) })}
        />
      </div>
      {instructions && instructions.length > 0 && (
        <details className="group mt-2">
          <summary className="cursor-pointer font-display text-subhead text-accent">
            Instructions
          </summary>
          <div className="pt-3">
            <InstructionsList instructions={instructions} />
          </div>
        </details>
      )}
    </Sheet>
  );
}
