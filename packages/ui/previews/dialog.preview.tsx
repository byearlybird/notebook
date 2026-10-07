import {
  Button,
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  Input,
} from "@studio/ui";

export function Confirm() {
  return (
    <Dialog>
      <DialogTrigger render={<Button intent="secondary" />}>Delete entry</DialogTrigger>
      <DialogPopup>
        <DialogTitle>Delete this entry?</DialogTitle>
        <DialogDescription>
          It will be removed from every view. This can't be undone.
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button intent="ghost" />}>Cancel</DialogClose>
          <DialogClose render={<Button intent="danger" />}>Delete</DialogClose>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

export function Form() {
  return (
    <Dialog>
      <DialogTrigger render={<Button intent="secondary" />}>Rename</DialogTrigger>
      <DialogPopup>
        <DialogCloseButton />
        <DialogTitle>Rename notebook</DialogTitle>
        <DialogDescription>Shown in the sidebar and page titles.</DialogDescription>
        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input defaultValue="Personal" />
        </Field>
        <div className="mt-6 flex justify-end">
          <DialogClose render={<Button />}>Save</DialogClose>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
