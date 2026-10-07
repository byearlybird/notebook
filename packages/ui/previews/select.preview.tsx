import {
  Field,
  FieldLabel,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@studio/ui";

const types = [
  { value: "note", label: "Note" },
  { value: "task", label: "Task" },
  { value: "event", label: "Event" },
];

export function Default() {
  return (
    <div className="max-w-sm">
      <Field>
        <FieldLabel>Type</FieldLabel>
        <Select items={types}>
          <SelectTrigger>
            <SelectValue placeholder="Choose a type" />
          </SelectTrigger>
          <SelectPopup>
            {types.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {type.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </Field>
    </div>
  );
}

export function Disabled() {
  return (
    <div className="max-w-sm">
      <Select defaultValue="task" disabled items={types}>
        <SelectTrigger aria-label="Type">
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          {types.map((type) => (
            <SelectItem key={type.value} value={type.value}>
              {type.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}
