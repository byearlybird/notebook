import {
  Button,
  Dialog,
  DialogClose,
  DialogCloseButton,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Textarea,
} from "@studio/ui";
import { describeParseError } from "@studio/utils";
import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { importFromPage } from "./import-from-page";
import type { RecipeContent } from "./recipe";
import { parseSchemaOrgRecipe } from "./schema-org-recipe";

type ImportRecipeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (content: RecipeContent) => void;
};

type Source = "link" | "json";

/**
 * Takes a recipe page's link, or a schema.org Recipe pasted as JSON, such as
 * one Claude wrote. Both end in the same schema.org parser.
 */
export function ImportRecipeDialog({ open, onOpenChange, onImport }: ImportRecipeDialogProps) {
  const linkRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup initialFocus={linkRef}>
        <DialogCloseButton />
        <DialogTitle>Import recipe</DialogTitle>
        {/* Mounted only while open, so each open starts empty */}
        <ImportRecipeForms
          open={open}
          linkRef={linkRef}
          onImport={(content) => {
            onOpenChange(false);
            onImport(content);
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}

function ImportRecipeForms({
  open,
  linkRef,
  onImport,
}: {
  open: boolean;
  linkRef: React.RefObject<HTMLInputElement | null>;
  onImport: (content: RecipeContent) => void;
}) {
  const [source, setSource] = useState<Source>("link");

  return (
    <div className="mt-4 flex flex-col gap-6">
      <SegmentedControl
        aria-label="Import from"
        className="self-start"
        value={source}
        onValueChange={(value) => setSource(value === "json" ? "json" : "link")}
      >
        <SegmentedControlItem value="link">Link</SegmentedControlItem>
        <SegmentedControlItem value="json">JSON</SegmentedControlItem>
      </SegmentedControl>
      {source === "link" ? (
        <LinkForm open={open} inputRef={linkRef} onImport={onImport} />
      ) : (
        <JsonForm onImport={onImport} />
      )}
    </div>
  );
}

type Status =
  | { readonly kind: "editing" }
  | { readonly kind: "importing" }
  | { readonly kind: "failed"; readonly message: string };

function LinkForm({
  open,
  inputRef,
  onImport,
}: {
  open: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onImport: (content: RecipeContent) => void;
}) {
  const [link, setLink] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "editing" });
  // Closing the dialog, or switching to JSON, while a page loads cancels the
  // import. Keyed on `open` so it aborts as the dialog starts to close, not when
  // the form unmounts after the popup animates out, by which time a reply could
  // have created the recipe.
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), [open]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = new AbortController();
    inFlight.current = controller;
    setStatus({ kind: "importing" });
    const imported = await importFromPage(link.trim(), controller.signal);
    if (controller.signal.aborted) return;
    if (imported.ok) onImport(imported.value);
    else setStatus({ kind: "failed", message: imported.error });
  }

  return (
    <form className="flex flex-col gap-6" onSubmit={(event) => void submit(event)}>
      <Field invalid={status.kind === "failed"}>
        <FieldLabel>Recipe page</FieldLabel>
        <FieldDescription>
          Works with sites that publish their recipes as schema.org data, as most do.
        </FieldDescription>
        <Input
          ref={inputRef}
          type="url"
          inputMode="url"
          placeholder="https://"
          required
          value={link}
          onChange={(event) => {
            setLink(event.currentTarget.value);
            setStatus({ kind: "editing" });
          }}
          enterKeyHint="go"
        />
        {status.kind === "failed" && <FieldError match>{status.message}</FieldError>}
      </Field>
      <div className="flex justify-end gap-3">
        <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
        <Button type="submit" disabled={status.kind === "importing"}>
          {status.kind === "importing" ? "Importing…" : "Import"}
        </Button>
      </div>
    </form>
  );
}

function JsonForm({ onImport }: { onImport: (content: RecipeContent) => void }) {
  const [json, setJson] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseSchemaOrgRecipe(json);
    if (parsed.ok) onImport(parsed.value);
    else setError(describeParseError(parsed.error));
  }

  return (
    <form className="flex flex-col gap-6" onSubmit={submit}>
      <Field invalid={error !== null}>
        <FieldLabel>Recipe JSON</FieldLabel>
        <FieldDescription>
          A schema.org Recipe. Its name, description, ingredients, steps and tags are kept.
        </FieldDescription>
        <Textarea
          rows={10}
          required
          value={json}
          onChange={(event) => {
            setJson(event.currentTarget.value);
            setError(null);
          }}
        />
        {error !== null && <FieldError match>{error}</FieldError>}
      </Field>
      <div className="flex justify-end gap-3">
        <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>
        <Button type="submit">Import</Button>
      </div>
    </form>
  );
}
