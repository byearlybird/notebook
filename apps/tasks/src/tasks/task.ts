import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { absurd, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { Project, ProjectID } from "../projects/project";

/** A task's ID, made by the device that created the task. */
export type TaskID = Branded<string, "TaskID">;

const newTaskID = (): TaskID => crypto.randomUUID() as TaskID;

/** Where a task stands, in the order the list shows them: what's moving first. */
export const STATUSES = ["in-progress", "todo", "backlog", "done", "canceled"] as const;
export type Status = (typeof STATUSES)[number];

/** Most pressing first; `none` sorts last. */
export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** A rough size, as T-shirt sizes: a guess at effort, not a number of hours or points. */
export const SIZES = ["none", "xs", "s", "m", "l", "xl"] as const;
export type Size = (typeof SIZES)[number];

/**
 * A task, filed in a project or in none (the Inbox). The description is free
 * text, line breaks and all. Tags are flat labels, such as an area or a kind
 * of work, the same across projects. Comments are records of their own
 * (`comments/comment.ts`), so comments made on two devices at once both stay.
 */
export const taskSchema = s.object({
  id: s.default(s.string<TaskID>(), newTaskID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  projectId: s.default(s.nullable(s.string<ProjectID>()), () => null),
  title: s.string(),
  description: s.default(s.string(), () => ""),
  status: s.default(s.enum(STATUSES), (): Status => "backlog"),
  priority: s.default(s.enum(PRIORITIES), (): Priority => "none"),
  size: s.default(s.enum(SIZES), (): Size => "none"),
  tags: s.default(s.array(s.string()), () => []),
});
export type Task = Infer<typeof taskSchema>;

/** What a person writes in a task as text, saved as they type. */
export type TaskText = Pick<Task, "title" | "description">;

export function parseTaskID(value: unknown): Result<TaskID, ParseError> {
  return parseID<TaskID>(value, "task ID");
}

/** The title to show, which is empty until someone types one. */
export const displayTitle = (task: Task): string => task.title || "Untitled task";

/** Whether a task still needs doing: not done, and not dropped. */
export const isOpen = (status: Status): boolean => status !== "done" && status !== "canceled";

export function statusLabel(status: Status): string {
  switch (status) {
    case "backlog":
      return "Backlog";
    case "todo":
      return "Todo";
    case "in-progress":
      return "In progress";
    case "done":
      return "Done";
    case "canceled":
      return "Canceled";
    default:
      return absurd(status);
  }
}

export function priorityLabel(priority: Priority): string {
  switch (priority) {
    case "urgent":
      return "Urgent";
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    case "none":
      return "No priority";
    default:
      return absurd(priority);
  }
}

export function sizeLabel(size: Size): string {
  switch (size) {
    case "none":
      return "No size";
    case "xs":
    case "s":
    case "m":
    case "l":
    case "xl":
      return size.toUpperCase();
    default:
      return absurd(size);
  }
}

/**
 * The project a task shows under, or null for the Inbox. A task can name a
 * project that is gone, such as one deleted on another device while this one
 * filed a task in it offline; it shows in the Inbox rather than nowhere.
 */
export function projectOf(task: Task, projects: readonly Project[]): Project | null {
  if (task.projectId === null) return null;
  return projects.find((project) => project.id === task.projectId) ?? null;
}

/** Whether a row or card has anything to show beside the title: a priority, a size, a tag, or a project to name. */
export function hasMeta(task: Task, project: Project | null): boolean {
  return (
    task.priority !== "none" || task.size !== "none" || task.tags.length > 0 || project !== null
  );
}

/** Most pressing first, and among equals the newest first. */
export function compareTasks(left: Task, right: Task): number {
  const byPriority = PRIORITIES.indexOf(left.priority) - PRIORITIES.indexOf(right.priority);
  if (byPriority !== 0) return byPriority;
  return right.createdAt.localeCompare(left.createdAt);
}

export type StatusGroup = { readonly status: Status; readonly tasks: readonly Task[] };

/** The tasks under their statuses, in `STATUSES` order, each sorted by `compareTasks`; empty statuses are left out. */
export function groupByStatus(tasks: readonly Task[]): StatusGroup[] {
  const groups: StatusGroup[] = [];
  for (const status of STATUSES) {
    const inStatus = tasks.filter((task) => task.status === status).sort(compareTasks);
    if (inStatus.length > 0) groups.push({ status, tasks: inStatus });
  }
  return groups;
}

/** Whether a search matches the task's title, description or tags, ignoring case. */
export function matchesSearch(task: Task, search: string): boolean {
  const needle = search.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return [task.title, task.description, ...task.tags].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}

/**
 * The fields of `draft` that differ from `saved`. Saving only those means an
 * edit here never overwrites another device's edit to a field this one left
 * alone: a description edited on a phone survives a title fixed on a laptop.
 */
export function changedText(saved: TaskText, draft: TaskText): Partial<TaskText> {
  let changes: Partial<TaskText> = {};
  if (draft.title !== saved.title) changes = { ...changes, title: draft.title };
  if (draft.description !== saved.description) {
    changes = { ...changes, description: draft.description };
  }
  return changes;
}
