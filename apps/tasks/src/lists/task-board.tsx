import { save } from "@studio/app";
import { Card } from "@studio/ui";
import { Link } from "@tanstack/react-router";
import { cva } from "class-variance-authority";
import { useState } from "react";
import type { DragEvent, ReactNode } from "react";
import type { Project } from "../projects/project";
import { useTasksSpace } from "../queries";
import { StatusIcon } from "../tasks/task-icons";
import {
  compareTasks,
  displayTitle,
  hasMeta,
  parseTaskID,
  projectOf,
  STATUSES,
  statusLabel,
} from "../tasks/task";
import type { Status, Task } from "../tasks/task";
import { TaskMeta } from "./task-meta";

/**
 * What a dragged card carries: its task's ID, under a type of its own so a
 * column ignores text or links dragged in from elsewhere. Lowercase, as
 * `dataTransfer.types` lists it.
 */
const DRAG_TYPE = "application/x-studio-task-id";

/**
 * A column per status, every one shown so a card can be dropped into it even
 * while the open filter hides the cards already there, and the tasks as cards
 * sorted as the list sorts them. Dropping a card on a column sets its status; a
 * card is also a link to its task, where the status can be picked, so it can
 * still be moved where dragging isn't available, such as with a keyboard.
 */
export function TaskBoard({
  tasks,
  projects,
}: {
  tasks: readonly Task[];
  /** Given in a list across projects, so each card names its own */
  projects: Project[] | undefined;
}) {
  const space = useTasksSpace();

  function moveTask(task: Task, status: Status) {
    if (task.status !== status) save(space.update("tasks", task.id, { status }));
  }

  return (
    // grow, so the columns reach the bottom of the page and an empty one is still a drop target
    <div className="-mx-4 flex grow gap-4 overflow-x-auto px-4 pb-2 lg:-mx-6 lg:px-6">
      {STATUSES.map((status) => (
        <BoardColumn
          key={status}
          status={status}
          tasks={tasks.filter((task) => task.status === status).sort(compareTasks)}
          onDrop={(taskId) => {
            const task = tasks.find((candidate) => candidate.id === taskId);
            if (task) moveTask(task, status);
          }}
        >
          {(task) => <TaskCard task={task} project={projects ? projectOf(task, projects) : null} />}
        </BoardColumn>
      ))}
    </div>
  );
}

// On desktop the columns share the board's width, down to a floor below which
// it scrolls sideways, so the window shows every column rather than the first
// few. Phones keep a wider floor: one column at a time, with the next peeking in.
const columnVariants = cva(
  "flex min-w-52 max-lg:min-w-72 flex-1 flex-col gap-2 rounded-content p-2 transition-colors duration-150 motion-reduce:transition-none",
  { variants: { over: { true: "bg-surface-hover", false: "bg-surface-hover/50" } } },
);

function BoardColumn({
  status,
  tasks,
  onDrop,
  children,
}: {
  status: Status;
  tasks: readonly Task[];
  onDrop: (taskId: Task["id"]) => void;
  children: (task: Task) => ReactNode;
}) {
  const [over, setOver] = useState(false);

  function accept(event: DragEvent) {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    const taskId = parseTaskID(event.dataTransfer.getData(DRAG_TYPE));
    if (taskId.ok) onDrop(taskId.value);
  }

  return (
    <section
      aria-label={statusLabel(status)}
      className={columnVariants({ over })}
      onDragEnter={accept}
      onDragOver={accept}
      onDragLeave={(event) => {
        // Leaving for a child still counts as over; only leaving the column itself ends it
        const into = event.relatedTarget;
        if (!(into instanceof Node && event.currentTarget.contains(into))) setOver(false);
      }}
      onDrop={drop}
    >
      <div className="flex items-center gap-2 px-1">
        <StatusIcon status={status} className="size-4" />
        <h2 className="font-display text-subhead">{statusLabel(status)}</h2>
        <p className="text-caption font-medium text-text-muted tabular-nums">{tasks.length}</p>
      </div>
      <ul className="flex min-h-16 flex-col gap-2">
        {tasks.map((task) => (
          <li key={task.id}>{children(task)}</li>
        ))}
      </ul>
    </section>
  );
}

/** A task as a card that can be dragged to another column, and opens the task when pressed. */
function TaskCard({ task, project }: { task: Task; project: Project | null }) {
  return (
    <Card
      interaction="pressable"
      className="gap-1.5 px-3 py-2.5 text-label"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, task.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      render={<Link to="/tasks/$taskId" params={{ taskId: task.id }} />}
    >
      <span className="line-clamp-3 font-medium text-text">{displayTitle(task)}</span>
      {hasMeta(task, project) && <TaskMeta task={task} project={project} />}
    </Card>
  );
}
