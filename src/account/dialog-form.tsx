import { describeError } from "@byearlybird/starling-client";
import {
  Button,
  DialogActions,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Message,
} from "@byearlybird/ui";
import type { InputProps } from "@byearlybird/ui";
import { useState } from "react";
import type { ReactNode, SubmitEvent } from "react";

type DialogFormProps = {
  title: string;
  description: ReactNode;
  submitLabel: string;
  intent?: "primary" | "danger";
  /** A returned message shows as the form's error. */
  onSubmit: (form: FormData) => Promise<string | void>;
  secondaryAction?: ReactNode;
  children?: ReactNode;
};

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
      const message = describeError(failure);
      // describeError knows the expected failures, so any other may be a bug.
      if (message === null) console.error(failure);
      setError(message ?? "Something went wrong. Try again.");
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
        {error && <Message tone="danger">{error}</Message>}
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
  description?: string;
};

export function DialogFormField({ label, description, ...props }: DialogFormFieldProps) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Input {...props} required />
      {description && <FieldDescription>{description}</FieldDescription>}
    </Field>
  );
}
