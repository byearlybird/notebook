import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { Button } from "./button";
import {
  Dialog,
  DialogActions,
  DialogCancel,
  DialogCloseButton,
  DialogPopup,
  DialogTitle,
} from "./dialog";
import type { DialogPopupProps } from "./dialog";
import { Input } from "./input";

export interface InputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Heads the dialog and labels its field. */
  title: string;
  submitText: string;
  /** The trimmed text; blank text doesn't submit. */
  onSubmit: (value: string) => void;
  defaultValue?: string;
  placeholder?: string;
  /** Pass `false` when submitting navigates away, so focus stays off the button that opened it. */
  finalFocus?: DialogPopupProps["finalFocus"];
}

/** A dialog that asks for one line of text, such as a name, and closes on submit. */
export function InputDialog({ open, onOpenChange, title, finalFocus, ...props }: InputDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup initialFocus={inputRef} finalFocus={finalFocus}>
        <DialogCloseButton />
        <DialogTitle>{title}</DialogTitle>
        {/* Mounted only while open, so each open starts from defaultValue */}
        <InputDialogForm
          {...props}
          inputRef={inputRef}
          label={title}
          onDone={() => onOpenChange(false)}
        />
      </DialogPopup>
    </Dialog>
  );
}

function InputDialogForm({
  submitText,
  onSubmit,
  defaultValue,
  placeholder,
  label,
  inputRef,
  onDone,
}: Omit<InputDialogProps, "open" | "onOpenChange" | "title" | "finalFocus"> & {
  label: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onDone: () => void;
}) {
  const [value, setValue] = useState(defaultValue ?? "");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    onDone();
    onSubmit(trimmed);
  }

  return (
    <form className="mt-4 flex flex-col gap-6" onSubmit={handleSubmit}>
      <Input
        ref={inputRef}
        aria-label={label}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
        placeholder={placeholder}
        required
        enterKeyHint="done"
      />
      <DialogActions>
        <DialogCancel />
        <Button type="submit">{submitText}</Button>
      </DialogActions>
    </form>
  );
}
