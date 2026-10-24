import { parseWeightUnit } from "../set-units";
import type { WeightUnit } from "../set-units";
import { orThrow } from "@studio/utils";
import { SelectField } from "../page/select-field";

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
      // The items are the only values the select offers, so another is a bug
      onValueChange={(unit) => onValueChange(orThrow(parseWeightUnit(unit), "Weight unit select"))}
    />
  );
}
