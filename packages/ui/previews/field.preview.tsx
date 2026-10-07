import { Field, FieldDescription, FieldError, FieldLabel, Input, Textarea } from "@studio/ui";

export function Default() {
  return (
    <div className="grid max-w-sm gap-6">
      <Field>
        <FieldLabel>Email</FieldLabel>
        <Input placeholder="you@example.com" type="email" />
        <FieldDescription>Only used to sign in.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Notes</FieldLabel>
        <Textarea placeholder="Anything else to add?" />
      </Field>
    </div>
  );
}

export function Invalid() {
  return (
    <div className="max-w-sm">
      <Field invalid>
        <FieldLabel>Name</FieldLabel>
        <Input defaultValue="x" />
        <FieldError match>Use at least two characters.</FieldError>
      </Field>
    </div>
  );
}

export function Disabled() {
  return (
    <div className="max-w-sm">
      <Field disabled>
        <FieldLabel>Workspace</FieldLabel>
        <Input defaultValue="Personal" />
        <FieldDescription>Set by your account.</FieldDescription>
      </Field>
    </div>
  );
}
