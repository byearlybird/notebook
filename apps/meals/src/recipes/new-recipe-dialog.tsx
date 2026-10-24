import {
  Button,
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogPopup,
  DialogTitle,
  Input,
} from "@studio/ui";
import { useRef, useState } from "react";
import type { SubmitEvent } from "react";

type NewRecipeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (title: string) => void;
};

/** Asks for a title only; the rest is written on the edit screen it opens. */
export function NewRecipeDialog({ open, onOpenChange, onCreate }: NewRecipeDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup initialFocus={inputRef}>
        <DialogCloseButton />
        <DialogTitle>New recipe</DialogTitle>
        {/* Mounted only while open, so each open starts empty */}
        <NewRecipeForm
          inputRef={inputRef}
          onSubmit={(title) => {
            onOpenChange(false);
            onCreate(title);
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

function NewRecipeForm({
  inputRef,
  onSubmit,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSubmit: (title: string) => void;
}) {
  const [title, setTitle] = useState("");

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed) onSubmit(trimmed);
  }

  return (
    <form className="mt-4 flex flex-col gap-6" onSubmit={submit}>
      <Input
        ref={inputRef}
        aria-label="Title"
        placeholder="e.g. Weeknight tomato pasta"
        required
        value={title}
        onChange={(event) => setTitle(event.currentTarget.value)}
        enterKeyHint="done"
      />
      <div className="flex justify-end gap-3">
        <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
        <Button type="submit">Create</Button>
      </div>
    </form>
  );
}
