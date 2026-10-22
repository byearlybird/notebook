import { ListChecksIcon } from "@phosphor-icons/react";
import { EmptyState } from "@studio/ui";
import {
  formatCalendarDate,
  formatRelativeDay,
  isSameDay,
  localDayFromKey,
  startOfWeek,
} from "@studio/utils";
import { cva } from "class-variance-authority";
import { useState } from "react";
import { toggleStatus } from "../entries/entry-model.ts";
import type { EntryID } from "../entries/entry-schema.ts";
import { useEntryActions } from "../entries/use-notebook.ts";
import { TaskCheckbox } from "../entry-glyph.tsx";
import { TabPage } from "../tab-page.tsx";
import { useToday } from "../use-today.ts";
import { taskSections, useListedTasks } from "./task-queries.ts";
import type { ListedTask, TaskEntry } from "./task-queries.ts";

const taskText = cva("min-w-0 flex-1 px-1 py-1 text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      incomplete: "",
    },
  },
});

/**
 * When a task is filed, said relative to today; nothing for a task filed today,
 * which its section already says.
 */
function filedLabel(task: TaskEntry, today: Date): string | null {
  const date = localDayFromKey(task.date);
  if (task.period === "week") {
    if (isSameDay(date, startOfWeek(today))) return "This week";
    return `Week of ${formatCalendarDate(date, { now: today })}`;
  }
  if (isSameDay(date, today)) return null;
  const relative = formatRelativeDay(date, today);
  if (relative) return relative;
  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  return `${weekday}, ${formatCalendarDate(date, { now: today })}`;
}

/**
 * Every open task in one list: today's, then those left behind, then those
 * ahead. Ticking one off here keeps it in place, checked, until the view
 * closes. A task's date opens that day in Home, where it can be edited.
 */
export function TasksView({ onOpenDate }: { onOpenDate: (date: Date) => void }) {
  const today = useToday();
  const { updateEntry } = useEntryActions();
  const [keptIds, setKeptIds] = useState<readonly EntryID[]>([]);
  const tasks = useListedTasks(keptIds);

  const toggle = (task: TaskEntry) => {
    if (!keptIds.includes(task.id)) setKeptIds([...keptIds, task.id]);
    updateEntry(task.id, toggleStatus).catch((error: unknown) => {
      console.error("Failed to save task", error);
    });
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
          detail="Tasks you add to a day or a week show up here until they're done."
        />
      ) : null}
      {shown.map((section) => (
        <TaskSection
          key={section.title}
          section={section}
          today={today}
          onToggle={toggle}
          onOpenDate={onOpenDate}
        />
      ))}
    </TabPage>
  );
}

type Section = { title: string; detail: string | null; tasks: ListedTask[] };

function TaskSection({
  section: { title, detail, tasks },
  today,
  onToggle,
  onOpenDate,
}: {
  section: Section;
  today: Date;
  onToggle: (task: TaskEntry) => void;
  onOpenDate: (date: Date) => void;
}) {
  return (
    <section aria-label={title}>
      <header className="sticky top-0 z-10 -mx-2 mb-1 flex items-baseline gap-2 bg-bg px-2 py-2">
        <h2 className="font-display text-heading font-semibold max-lg:text-subhead">{title}</h2>
        {detail ? <p className="text-caption font-medium text-text-muted">{detail}</p> : null}
        <span className="h-px flex-1 self-center bg-border" aria-hidden="true" />
      </header>
      <ul className="flex flex-col gap-1">
        {tasks.map(({ task, parentText }) => {
          const label = filedLabel(task, today);
          return (
            <li key={task.id} className="flex items-start gap-2">
              <TaskCheckbox status={task.status} onToggle={() => onToggle(task)} />
              <p className={taskText({ status: task.status })}>
                {parentText ? <span className="text-text-muted">{parentText} › </span> : null}
                {task.text}
              </p>
              {label ? (
                <button
                  type="button"
                  className="mt-1.5 shrink-0 rounded-content text-caption font-medium text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
                  aria-label={`${label}: open in Home`}
                  onClick={() => onOpenDate(localDayFromKey(task.date))}
                >
                  {label}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
