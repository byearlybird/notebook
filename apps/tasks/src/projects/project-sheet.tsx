import { save } from "@studio/app";
import { Button, Field, FieldLabel, Input, Sheet, Textarea } from "@studio/ui";
import { useState } from "react";
import { useTasksSpace } from "../queries";
import type { Project } from "./project";

type Draft = Pick<Project, "name" | "description">;

/**
 * A project's name and description, saved together with Save. It writes only
 * the fields that changed, so it never overwrites another device's edit to the
 * other one.
 */
export function ProjectSheet({
  project,
  open,
  onOpenChange,
}: {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const space = useTasksSpace();
  const [draft, setDraft] = useState<Draft>(() => draftOf(project));
  // Each opening starts from the project as it is now, which may have synced since the last
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(draftOf(project));
  }

  function submit() {
    const name = draft.name.trim();
    const description = draft.description.trim();
    const changes: { name?: string; description?: string } = {};
    if (name !== project.name) changes.name = name;
    if (description !== project.description) changes.description = description;
    if (Object.keys(changes).length > 0) save(space.update("projects", project.id, changes));
    onOpenChange(false);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Edit project"
      footer={
        <Button className="flex-1" disabled={draft.name.trim() === ""} onClick={submit}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Description</FieldLabel>
          <Textarea
            rows={4}
            value={draft.description}
            placeholder="What the project is for"
            onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })}
          />
        </Field>
      </div>
    </Sheet>
  );
}

const draftOf = (project: Project): Draft => ({
  name: project.name,
  description: project.description,
});
