import {
  CalendarBlankIcon,
  CheckCircleIcon,
  XCircleIcon,
  ListChecksIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { save } from "@studio/app";
import { EmptyState, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@studio/ui";
import { formatCalendarDate, formatRelativeDay, isSameDay, localDayFromKey } from "@studio/utils";
import { cva } from "class-variance-authority";
import { useState } from "react";
import { toggleStatus, toggleTaskStatus } from "@studio/notebook-core/entries/entry-model";
import type { Content } from "@studio/notebook-core/entries/entry-model";
import type { EntryID, TaskStatus } from "@studio/notebook-core/entries/entry-schema";
import { useEntryActions } from "../entries/use-notebook";
import { TaskCheckbox } from "../editor/entry-glyph";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import type { DatePick } from "../editor/use-list-editing";
import { TabPage } from "../layout/tab-page";
import { useToday } from "../use-today";
import { taskSections } from "@studio/notebook-core/tasks/task-queries";
import { useListedTasks } from "./use-listed-tasks";
import type { ListedTask, TaskEntry } from "@studio/notebook-core/tasks/task-queries";

/** The task's text is the button that opens its actions, and stays lit while they're open. */
const taskText = cva(
  "min-w-0 flex-1 rounded-detail px-1 py-1 text-start text-body transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring data-popup-open:bg-surface-hover motion-reduce:transition-none",
  {
    variants: {
      status: {
        complete: "text-text-muted",
        cancelled: "text-text-muted line-through",
        incomplete: "",
      },
    },
  },
);

/**
 * When a task is filed, said relative to today, to head its filing's tasks;
 * nothing for a task filed today, which its section already says.
 */
function filedLabel(task: TaskEntry, today: Date): string | null {
  const date = localDayFromKey(task.date);
  if (isSameDay(date, today)) return null;
  const relative = formatRelativeDay(date, today);
  if (relative) return relative;
  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  return `${weekday}, ${formatCalendarDate(date, { now: today })}`;
}

/**
 * Every open task in one list: today's, then those left behind, then those
 * ahead. Ticking one off here keeps it in place, checked, until the view
 * closes. Tapping a task opens its actions; its text is edited in Home, which
 * a task's date opens at that day.
 */
export function TasksView({ onOpenDate }: { onOpenDate: (date: Date) => void }) {
  const today = useToday();
  const { deleteEntry, moveEntryToDay, updateEntry } = useEntryActions();
  const [keptIds, setKeptIds] = useState<readonly EntryID[]>([]);
  const [movingTask, setMovingTask] = useState<TaskEntry | null>(null);
  const tasks = useListedTasks(keptIds);

  const toggle = (task: TaskEntry, transform: (content: Content) => Content) => {
    if (!keptIds.includes(task.id)) setKeptIds([...keptIds, task.id]);
    save(updateEntry(task.id, transform));
  };

  const datePick: DatePick | null = movingTask && {
    dayKey: movingTask.date,
    moveTo: (date) => {
      setMovingTask(null);
      save(moveEntryToDay(movingTask.id, date));
    },
    cancel: () => setMovingTask(null),
  };

  if (!tasks) return <TabPage title="Tasks" />;

  const sections = taskSections(tasks, today);
  const pastOpen = sections.past.filter(({ task }) => task.status === "incomplete").length;
  const shown: Section[] = [
    {
      title: "Today",
      detail: formatCalendarDate(today, { month: "long", weekday: true, now: today }),
      tasks: sections.today,
    },
    { title: "Past", detail: pastOpen > 0 ? `${pastOpen} still open` : null, tasks: sections.past },
    { title: "Upcoming", detail: null, tasks: sections.upcoming },
  ].filter((section) => section.tasks.length > 0);

  return (
    <TabPage title="Tasks" className="gap-10">
      {shown.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          title="No open tasks"
          detail="Tasks you add to a day show up here until they're done."
        />
      ) : null}
      {shown.map((section) => (
        <TaskSection
          key={section.title}
          section={section}
          today={today}
          onToggle={toggle}
          onMoveToDate={setMovingTask}
          onDelete={(task) => save(deleteEntry(task.id))}
          onOpenDate={onOpenDate}
        />
      ))}
      <MoveToDatePicker datePick={datePick} today={today} />
    </TabPage>
  );
}

/** Tasks filed on the same day, named by the first of them. */
type Filing = { filed: TaskEntry; tasks: ListedTask[] };

/**
 * Runs of tasks filed on the same day. Sections arrive sorted by day, so each
 * run is a whole day and gets one date heading.
 */
function groupByFiling(tasks: ListedTask[]): Filing[] {
  const filings: Filing[] = [];
  for (const listed of tasks) {
    const current = filings.at(-1);
    if (current && current.filed.date === listed.task.date) {
      current.tasks.push(listed);
    } else {
      filings.push({ filed: listed.task, tasks: [listed] });
    }
  }
  return filings;
}

type Section = { title: string; detail: string | null; tasks: ListedTask[] };

type TaskActions = {
  onToggle: (task: TaskEntry, transform: (content: Content) => Content) => void;
  onMoveToDate: (task: TaskEntry) => void;
  onDelete: (task: TaskEntry) => void;
};

function TaskSection({
  section: { title, detail, tasks },
  today,
  onOpenDate,
  onToggle,
  onMoveToDate,
  onDelete,
}: TaskActions & {
  section: Section;
  today: Date;
  onOpenDate: (date: Date) => void;
}) {
  return (
    <section aria-label={title}>
      <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-baseline gap-2 vellum-flush px-2 py-2">
        <h2 className="text-subhead font-semibold">{title}</h2>
        {detail ? <p className="text-caption font-medium text-text-muted">{detail}</p> : null}
        <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
      </header>
      <div className="flex flex-col gap-4">
        {groupByFiling(tasks).map(({ filed, tasks: filedTasks }) => {
          const label = filedLabel(filed, today);
          return (
            <div key={filed.date}>
              {label ? (
                <h3 className="mb-1">
                  <button
                    type="button"
                    className="rounded-detail text-caption font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
                    aria-label={`${label}: open in Home`}
                    onClick={() => onOpenDate(localDayFromKey(filed.date))}
                  >
                    {label}
                  </button>
                </h3>
              ) : null}
              <ul className="flex flex-col gap-1">
                {filedTasks.map((listed) => (
                  <TaskRow
                    key={listed.task.id}
                    listed={listed}
                    onToggle={onToggle}
                    onMoveToDate={onMoveToDate}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * A task's checkbox, for the quick tick, and its text, which opens the rest of
 * its actions. Moving a nested task is left to its root, which it's filed
 * with, and deleting one with entries under it is refused, as in Home.
 */
function TaskRow({
  listed: { task, parentText, hasChildren },
  onToggle,
  onMoveToDate,
  onDelete,
}: TaskActions & { listed: ListedTask }) {
  const setStatus = (status: TaskStatus) =>
    onToggle(task, (content) => toggleTaskStatus(content, status));

  return (
    <li className="flex items-start gap-2">
      <TaskCheckbox status={task.status} onToggle={() => onToggle(task, toggleStatus)} />
      <Menu>
        <MenuTrigger className={taskText({ status: task.status })}>
          {parentText ? <span className="text-text-muted">{parentText} › </span> : null}
          {task.text}
        </MenuTrigger>
        {/* The trigger spans the row for its hit area; the menu needn't match its width. */}
        <MenuPopup className="min-w-45!">
          <MenuItem onClick={() => setStatus("complete")}>
            <CheckCircleIcon />
            {task.status === "complete" ? "Reopen task" : "Complete task"}
          </MenuItem>
          <MenuItem onClick={() => setStatus("cancelled")}>
            <XCircleIcon />
            {task.status === "cancelled" ? "Reopen task" : "Cancel task"}
          </MenuItem>
          <MenuItem disabled={task.parentId !== null} onClick={() => onMoveToDate(task)}>
            <CalendarBlankIcon />
            Move to date…
          </MenuItem>
          <MenuSeparator />
          <MenuItem intent="danger" disabled={hasChildren} onClick={() => onDelete(task)}>
            <TrashIcon />
            Delete
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
