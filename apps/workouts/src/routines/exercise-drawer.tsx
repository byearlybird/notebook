import type { WeightUnit } from "../set-units.ts";
import { Button, Field, FieldLabel, Input } from "@studio/ui";
import { TrashIcon } from "@phosphor-icons/react";
import { InstructionsList } from "../exercises/instructions-list.tsx";
import { SelectField } from "../page/select-field.tsx";
import { Sheet } from "../page/sheet.tsx";
import { WeightUnitSelect } from "../settings/weight-unit-select.tsx";

const range = (count: number) =>
  Array.from({ length: count }, (_, idx) => ({
    label: String(idx + 1),
    value: String(idx + 1),
  }));

const setOptions = range(10);
const repOptions = range(30);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  instructions?: string[];
  defaultWeight: number;
  weightUnit: WeightUnit;
  sets: number;
  reps: number;
  onWeightChange: (weight: number) => void;
  onWeightUnitChange: (unit: WeightUnit) => void;
  onSetsChange: (sets: number) => void;
  onRepsChange: (reps: number) => void;
  onRemove: () => void;
};

export function ExerciseDrawer({
  open,
  onOpenChange,
  name,
  instructions,
  defaultWeight,
  weightUnit,
  sets,
  reps,
  onWeightChange,
  onWeightUnitChange,
  onSetsChange,
  onRepsChange,
  onRemove,
}: Props) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={name}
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
            defaultValue={defaultWeight}
            onChange={(event) => {
              // A cleared or half-typed field reads "", which Number() takes as 0
              const { value } = event.currentTarget;
              if (value !== "" && !Number.isNaN(Number(value))) onWeightChange(Number(value));
            }}
          />
        </Field>
        <WeightUnitSelect
          className="w-28"
          label="Unit"
          value={weightUnit}
          onValueChange={onWeightUnitChange}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Sets"
          items={setOptions}
          value={String(sets)}
          onValueChange={(value) => onSetsChange(Number(value))}
        />
        <SelectField
          label="Reps"
          items={repOptions}
          value={String(reps)}
          onValueChange={(value) => onRepsChange(Number(value))}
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
