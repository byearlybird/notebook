import { CheckIcon, PlusIcon } from "@phosphor-icons/react";
import { useStore } from "@nanostores/react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  isCoarsePointer,
  ListRow,
  ListRowContent,
  ListRowTitle,
  Sheet,
  SheetFooter,
  SheetPopup,
} from "@byearlybird/ui";
import { useState } from "react";
import type { FormEvent } from "react";
import { save } from "../shared/save";
import { SheetTop } from "../shared/sheet-top";
import type { NotebookID, NotebookListing } from "../libs/notebooks/notebook-list";
import { openNotebook } from "./open-notebook";
import {
  $manageNotebooksOpen,
  $newNotebookOpen,
  useNotebookListActions,
  useNotebooks,
} from "./use-notebooks";

const NAME_MAX_LENGTH = 60;

export function NewNotebookDialog() {
  const open = useStore($newNotebookOpen);
  const actions = useNotebookListActions();
  const [name, setName] = useState("");
  const trimmedName = name.trim();
  const close = () => {
    $newNotebookOpen.set(false);
    setName("");
  };
  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmedName) return;
    save(actions.add(trimmedName).then(close));
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? $newNotebookOpen.set(true) : close())}>
      <DialogPopup>
        <form className="flex flex-col gap-4" onSubmit={create}>
          <DialogTitle>New notebook</DialogTitle>
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input
              placeholder="Work"
              maxLength={NAME_MAX_LENGTH}
              autoFocus={!isCoarsePointer()}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <DialogActions>
            <DialogCancel />
            <Button type="submit" disabled={!trimmedName}>
              Create
            </Button>
          </DialogActions>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

export function ManageNotebooksSheet() {
  const open = useStore($manageNotebooksOpen);
  const { listed } = useNotebooks();
  const [editingID, setEditingID] = useState<NotebookID>();
  // Looked up on every render, so a rename elsewhere shows, and a deletion elsewhere goes back to
  // the list.
  const editing = listed.find(({ id }) => id === editingID);
  const showList = () => setEditingID(undefined);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) showList();
        $manageNotebooksOpen.set(next);
      }}
    >
      <SheetPopup size="tall">
        <SheetTop
          title={editing?.name ?? "Notebooks"}
          back={editing && { label: "Back to notebooks", onClick: showList }}
        />
        {editing ? (
          <NotebookForm key={editing.id} notebook={editing} onDone={showList} />
        ) : (
          <NotebookList onEdit={setEditingID} />
        )}
      </SheetPopup>
    </Sheet>
  );
}

function NotebookList({ onEdit }: { onEdit: (id: NotebookID) => void }) {
  const { listed, open } = useNotebooks();
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col">
        {listed.map((notebook) => (
          <li key={notebook.id}>
            <ListRow
              ground="surface"
              aria-current={notebook.id === open.id ? "true" : undefined}
              render={
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => onEdit(notebook.id)}
                />
              }
            >
              <ListRowContent>
                <ListRowTitle>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{notebook.name}</span>
                    {notebook.id === open.id && (
                      <CheckIcon aria-label="Open" className="size-4 text-accent" />
                    )}
                  </span>
                </ListRowTitle>
              </ListRowContent>
            </ListRow>
          </li>
        ))}
      </ul>
      <Button
        intent="secondary"
        size="sm"
        className="mt-2 self-start"
        onClick={() => $newNotebookOpen.set(true)}
      >
        <PlusIcon aria-hidden="true" />
        New notebook
      </Button>
    </div>
  );
}

function NotebookForm({ notebook, onDone }: { notebook: NotebookListing; onDone: () => void }) {
  const { listed, open } = useNotebooks();
  const actions = useNotebookListActions();
  const [name, setName] = useState(notebook.name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const trimmedName = name.trim();
  const isLast = listed.length === 1;

  const remove = () => {
    setConfirmingDelete(false);
    save(actions.remove(notebook.id).then(onDone));
  };

  return (
    <form
      className="flex grow flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmedName) return;
        if (trimmedName === notebook.name) return onDone();
        save(actions.rename(notebook.id, trimmedName).then(onDone));
      }}
    >
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input
          maxLength={NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      {notebook.id !== open.id && (
        <Button
          intent="secondary"
          size="sm"
          className="self-start"
          onClick={() => {
            openNotebook(notebook.id);
            $manageNotebooksOpen.set(false);
          }}
        >
          Open notebook
        </Button>
      )}

      <SheetFooter>
        <div className="flex flex-col gap-3">
          <div className="flex gap-3">
            <Button
              intent="outline-danger"
              disabled={isLast}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete
            </Button>
            <Button type="submit" className="flex-1" disabled={!trimmedName}>
              Save
            </Button>
          </div>
          {isLast && (
            <p className="text-caption text-text-muted">
              Your only notebook can't be deleted. Add another first.
            </p>
          )}
        </div>
      </SheetFooter>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogPopup>
          <DialogTitle>Delete {notebook.name}?</DialogTitle>
          <DialogDescription>
            This removes {notebook.name} and everything in it, on this device and, if you sync, on
            your other devices. It can't be undone.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button intent="danger" onClick={remove}>
              Delete notebook
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </form>
  );
}
