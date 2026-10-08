import { weightUnitSchema, type WeightUnit } from "$lib/db";
import { SelectField } from "./SelectField";

const items = [
  { label: "lbs", value: "lbs" },
  { label: "kg", value: "kg" },
];

type Props = {
  label: string;
  labelHidden?: boolean;
  value: WeightUnit;
  onValueChange: (unit: WeightUnit) => void;
  className?: string;
};

export function WeightUnitSelect({ onValueChange, ...props }: Props) {
  return (
    <SelectField
      {...props}
      items={items}
      onValueChange={(unit) => onValueChange(weightUnitSchema.parse(unit))}
    />
  );
}
