import { TagIcon } from "@phosphor-icons/react";
import { Badge } from "@studio/ui";
import type { Project } from "../projects/project";
import { PriorityIcon } from "../tasks/task-icons";
import { priorityLabel, sizeLabel } from "../tasks/task";
import type { Task } from "../tasks/task";

/**
 * A line of what's set of a task's priority, size and tags and, given one, its
 * project; shared by the list's rows and the board's cards.
 */
export function TaskMeta({ task, project }: { task: Task; project: Project | null }) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-text-muted">
      {task.priority !== "none" && (
        <span className="flex shrink-0 items-center gap-1.5">
          <PriorityIcon priority={task.priority} />
          <span className="sr-only">Priority </span>
          {priorityLabel(task.priority)}
        </span>
      )}
      {task.size !== "none" && (
        <Badge className="shrink-0">
          <span className="sr-only">Size </span>
          {sizeLabel(task.size)}
        </Badge>
      )}
      {task.tags.length > 0 && <RowTags tags={task.tags} />}
      {project && <span className="truncate">{project.name}</span>}
    </span>
  );
}

const ROW_TAG_COUNT = 2;

/**
 * The first couple of tags and a count of the rest, as Meals shows a recipe's:
 * long tags truncate rather than pushing the count out of sight.
 */
function RowTags({ tags }: { tags: readonly string[] }) {
  const moreCount = tags.length - ROW_TAG_COUNT;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <TagIcon aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only">Tags:</span>
      <span className="truncate">{tags.slice(0, ROW_TAG_COUNT).join(", ")}</span>
      {moreCount > 0 && <span className="shrink-0">+{moreCount}</span>}
    </span>
  );
}
