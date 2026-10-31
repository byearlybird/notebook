import {
  DotsThreeVerticalIcon,
  FolderSimpleIcon,
  TrayIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import {
  BackButton,
  NotFound,
  Page,
  PageHeader,
  save,
  useDebouncedSave,
  useGoBack,
} from "@studio/app";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  Textarea,
} from "@studio/ui";
import { formatCalendarDate } from "@studio/utils";
import { useRef, useState } from "react";
import { deleteTask } from "../actions";
import { CommentThread } from "../comments/comment-thread";
import { homeListOf, listHref } from "../lists/task-list";
import type { Project, ProjectID } from "../projects/project";
import { useTagsInUse, useTask, useTasksSpace } from "../queries";
import { SelectField } from "./select-field";
import { completeTag, sameTags, tagsFromText, tagSuggestions } from "./tags";
import type { SelectOption } from "./select-field";
import { PriorityIcon, StatusIcon } from "./task-icons";
import {
  changedText,
  displayTitle,
  PRIORITIES,
  priorityLabel,
  projectOf,
  SIZES,
  sizeLabel,
  STATUSES,
  statusLabel,
} from "./task";
import type { Task, TaskID, TaskText } from "./task";

const SAVE_DELAY_MS = 400;

export function TaskPage({ taskId }: { taskId: TaskID }) {
  const data = useTask(taskId);
  const [leaving, setLeaving] = useState(false);
  if (leaving || data === undefined) return null;
  if (data === null) return <NotFound />;
  return <TaskView task={data.task} projects={data.projects} onLeave={() => setLeaving(true)} />;
}

function TaskView({
  task,
  projects,
  onLeave,
}: {
  task: Task;
  projects: Project[];
  /** Called as the task is deleted, so the screen shows nothing while it goes rather than "not found" */
  onLeave: () => void;
}) {
  const space = useTasksSpace();
  const listUrl = listHref(homeListOf(task, projects));
  const goBack = useGoBack(listUrl);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  function removeTask() {
    onLeave();
    goBack();
    save(deleteTask(space, task.id));
  }

  const update = (changes: Partial<Omit<Task, "id">>) =>
    save(space.update("tasks", task.id, changes));

  return (
    <Page className="max-w-5xl">
      <PageHeader
        leading={<BackButton fallbackHref={listUrl} />}
        actions={
          <Menu>
            <MenuTrigger render={<Button intent="ghost" size="icon" aria-label="Task options" />}>
              <DotsThreeVerticalIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem intent="danger" onClick={() => setConfirmingDelete(true)}>
                <TrashIcon />
                Delete task
              </MenuItem>
            </MenuPopup>
          </Menu>
        }
      />

      {/* Phones stack text, properties, then comments; desktop puts the properties in a column beside both */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-x-10">
        <TaskTextEditor task={task} />
        <aside
          aria-label="Properties"
          className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          <SelectField
            label="Status"
            options={STATUSES.map((status) => ({
              value: status,
              label: statusLabel(status),
              icon: <StatusIcon status={status} className="size-4" />,
            }))}
            value={task.status}
            onValueChange={(status) => update({ status })}
          />
          <SelectField
            label="Priority"
            options={PRIORITIES.map((priority) => ({
              value: priority,
              label: priorityLabel(priority),
              icon: <PriorityIcon priority={priority} />,
            }))}
            value={task.priority}
            onValueChange={(priority) => update({ priority })}
          />
          <SelectField
            label="Size"
            options={SIZES.map((size) => ({ value: size, label: sizeLabel(size) }))}
            value={task.size}
            onValueChange={(size) => update({ size })}
          />
          <SelectField
            label="Project"
            options={projectOptions(projects)}
            value={projectOf(task, projects)?.id ?? INBOX}
            onValueChange={(value) => update({ projectId: value === INBOX ? null : value })}
          />
          <TagsField task={task} />
          <p className="text-caption text-text-muted">
            Created {formatCalendarDate(new Date(task.createdAt))}
          </p>
        </aside>
        <CommentThread taskId={task.id} />
      </div>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogPopup>
          <DialogTitle>Delete task?</DialogTitle>
          <DialogDescription>
            {displayTitle(task)} and its comments will be deleted. This can't be undone.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button
              intent="danger"
              onClick={() => {
                setConfirmingDelete(false);
                removeTask();
              }}
            >
              Delete
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </Page>
  );
}

/** The project select's value for no project, which no project ID can equal: those are UUIDs. */
const INBOX = "inbox";

function projectOptions(projects: readonly Project[]): SelectOption<ProjectID | typeof INBOX>[] {
  return [
    { value: INBOX, label: "Inbox", icon: <TrayIcon aria-hidden="true" className="size-4" /> },
    ...projects.map((project) => ({
      value: project.id,
      label: project.name,
      icon: <FolderSimpleIcon aria-hidden="true" className="size-4" />,
    })),
  ];
}

/**
 * The title and description, saved as you type, debounced, and flushed when
 * the screen closes or the app goes to the background. The fields render from
 * their own draft rather than from storage, so a title edited on another device
 * while this is open shows once it closes, unless this screen changes it too.
 */
function TaskTextEditor({ task }: { task: Task }) {
  const space = useTasksSpace();
  const [draft, setDraft] = useState<TaskText>(() => ({
    title: task.title,
    description: task.description,
  }));

  // What this screen last wrote, to write only what changed since. The route
  // remounts the screen for another task, and the space stays open for the page's life.
  const saved = useRef<TaskText>(task);
  const saveSoon = useDebouncedSave((text: TaskText) => {
    const changes = changedText(saved.current, text);
    if (Object.keys(changes).length === 0) return;
    saved.current = text;
    save(space.update("tasks", task.id, changes));
  }, SAVE_DELAY_MS);

  function change(field: keyof TaskText, value: string) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    saveSoon.call({ title: next.title.trim(), description: next.description.trim() });
  }

  return (
    <div className="flex flex-col gap-5">
      <Field>
        <FieldLabel>Title</FieldLabel>
        <Input
          value={draft.title}
          placeholder="Untitled task"
          onChange={(event) => change("title", event.currentTarget.value)}
        />
      </Field>
      <Field>
        <FieldLabel>Description</FieldLabel>
        <Textarea
          rows={Math.max(6, draft.description.split("\n").length + 1)}
          value={draft.description}
          placeholder="Add details, links or acceptance criteria"
          onChange={(event) => change("description", event.currentTarget.value)}
        />
      </Field>
    </div>
  );
}

/**
 * Tags typed comma-separated, saved as you type like the text, with the tags
 * other tasks use offered below as buttons: tapping one finishes the tag being
 * typed, so spellings stay consistent without a list of tags to manage.
 */
function TagsField({ task }: { task: Task }) {
  const space = useTasksSpace();
  const inUse = useTagsInUse();
  const [text, setText] = useState(() => task.tags.join(", "));

  // What this field last wrote, as `TaskTextEditor` keeps its own
  const saved = useRef<readonly string[]>(task.tags);
  const saveSoon = useDebouncedSave((tags: string[]) => {
    if (sameTags(saved.current, tags)) return;
    saved.current = tags;
    save(space.update("tasks", task.id, { tags }));
  }, SAVE_DELAY_MS);

  function change(next: string) {
    setText(next);
    saveSoon.call(tagsFromText(next));
  }

  const suggestions = tagSuggestions(inUse ?? [], text);
  return (
    <Field>
      <FieldLabel>Tags</FieldLabel>
      <Input
        value={text}
        placeholder="e.g. electrical, waiting"
        onChange={(event) => change(event.currentTarget.value)}
      />
      <FieldDescription>Separated by commas.</FieldDescription>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((tag) => (
            <Button
              key={tag}
              intent="secondary"
              size="sm"
              onClick={() => change(completeTag(text, tag))}
            >
              {tag}
            </Button>
          ))}
        </div>
      )}
    </Field>
  );
}
