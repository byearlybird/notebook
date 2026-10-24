import {
  Button,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
} from "@studio/ui";
import { useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

export type FormField = {
  name: string;
  label: string;
  type: "email" | "password" | "code";
  autoComplete: "email" | "one-time-code" | "current-password" | "new-password";
};

type DialogFormProps = {
  title: string;
  description: ReactNode;
  fields: readonly FormField[];
  submitLabel: string;
  /** Red for a submit that deletes data. */
  destructive?: boolean;
  /** Runs with the fields' values; a returned message shows as the form's error. */
  onSubmit: (values: Record<string, string>) => Promise<string | void>;
  /** Shown beside the submit button, such as a way out of this step. */
  secondaryAction?: ReactNode;
};

/**
 * A dialog's body: a form whose submit runs `onSubmit`, showing the problem it
 * returns or the error it rejects with. Render it inside an open `Dialog`.
 */
export function DialogForm({
  title,
  description,
  fields,
  submitLabel,
  destructive = false,
  onSubmit,
  secondaryAction,
}: DialogFormProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const problem = await onSubmit(values);
      if (problem) setError(problem);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogPopup>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        {fields.map(({ name, label, type, autoComplete }) => (
          <Field key={name}>
            <FieldLabel>{label}</FieldLabel>
            <Input
              type={type === "code" ? "text" : type}
              inputMode={type === "code" ? "numeric" : undefined}
              pattern={type === "code" ? "[0-9]{6}" : undefined}
              autoComplete={autoComplete}
              required
              value={values[name] ?? ""}
              onChange={(event) => {
                const { value } = event.currentTarget;
                setValues((previous) => ({ ...previous, [name]: value }));
              }}
            />
          </Field>
        ))}
        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          {secondaryAction}
          <Button type="submit" intent={destructive ? "danger" : "primary"} disabled={busy}>
            {busy ? "Working…" : submitLabel}
          </Button>
        </div>
      </form>
    </DialogPopup>
  );
}
