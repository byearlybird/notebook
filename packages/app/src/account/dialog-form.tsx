import {
  Button,
  DialogActions,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
} from "@studio/ui";
import type { InputProps } from "@studio/ui";
import { useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

type DialogFormProps = {
  title: string;
  description: ReactNode;
  submitLabel: string;
  /** The submit button's look: `danger` for a submit that deletes data. */
  intent?: "primary" | "danger";
  /** Runs with the form's values; a returned message shows as the form's error. */
  onSubmit: (form: FormData) => Promise<string | void>;
  /** Shown beside the submit button, such as a way out of this step. */
  secondaryAction?: ReactNode;
  /** The fields, each a `DialogFormField`. */
  children: ReactNode;
};

/**
 * A dialog's body: a form whose submit runs `onSubmit`, showing the problem it
 * returns or the error it rejects with. Render it inside an open `Dialog`.
 */
export function DialogForm({
  title,
  description,
  submitLabel,
  intent = "primary",
  onSubmit,
  secondaryAction,
  children,
}: DialogFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const problem = await onSubmit(form);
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
        {children}
        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}
        <DialogActions>
          {secondaryAction}
          <Button type="submit" intent={intent} disabled={busy}>
            {busy ? "Working…" : submitLabel}
          </Button>
        </DialogActions>
      </form>
    </DialogPopup>
  );
}

type DialogFormFieldProps = Omit<InputProps, "name" | "required"> & {
  name: string;
  label: string;
};

/** A labelled, required input of a `DialogForm`, read back by its `name`. */
export function DialogFormField({ label, ...props }: DialogFormFieldProps) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Input {...props} required />
    </Field>
  );
}
