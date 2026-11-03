import {
  Field,
  FieldLabel,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@studio/ui";
import type { ReactNode } from "react";

export type SelectOption<V extends string> = {
  readonly value: V;
  readonly label: string;
  /** Leads the label, in the list and in the closed control */
  readonly icon?: ReactNode;
};

/** A labelled select over a flat list of options, which writes as soon as one is picked. */
export function SelectField<V extends string>({
  label,
  options,
  value,
  onValueChange,
}: {
  label: string;
  options: readonly SelectOption<V>[];
  value: V;
  onValueChange: (value: V) => void;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select
        items={options.map((option) => ({ value: option.value, label: option.label }))}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next);
        }}
      >
        <SelectTrigger>
          <SelectValue>
            {(chosen: V) => (
              <OptionLabel option={options.find((option) => option.value === chosen)} />
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              <OptionLabel option={option} />
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </Field>
  );
}

function OptionLabel<V extends string>({ option }: { option: SelectOption<V> | undefined }) {
  if (!option) return null;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {option.icon}
      <span className="truncate">{option.label}</span>
    </span>
  );
}
