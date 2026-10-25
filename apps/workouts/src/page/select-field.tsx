import {
  Field,
  FieldLabel,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@studio/ui";
import { cx } from "class-variance-authority";

type Option = { label: string; value: string };

type Props = {
  label: string;
  /** Kept for assistive tech where the row around the select already says what it is */
  labelHidden?: boolean;
  items: Option[];
  value?: string;
  defaultValue?: string;
  onValueChange: (value: string) => void;
  className?: string;
};

/** A labelled select over a flat list of options. */
export function SelectField({
  label,
  labelHidden,
  items,
  value,
  defaultValue,
  onValueChange,
  className,
}: Props) {
  return (
    <Field className={className}>
      <FieldLabel className={cx(labelHidden && "sr-only")}>{label}</FieldLabel>
      <Select
        items={items}
        value={value}
        defaultValue={defaultValue}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </Field>
  );
}
