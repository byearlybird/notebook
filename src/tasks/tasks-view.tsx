import { CalendarBlankIcon, ListChecksIcon, TrashIcon } from "@phosphor-icons/react";
import {
  Button,
  Card,
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
  EmptyState,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  TextButton,
} from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { useState } from "react";
import type { ReactNode } from "react";
import { save } from "../shared/save";
import { useToday } from "../shared/use-today";
import { formatCalendarDate } from "../utils/date";
import { plural } from "../utils/plural";
import type { EntryID } from "../libs/entries/entry-schema";
import { useEntryActions } from "../use-notebook";
import { TaskCheckbox } from "../editor/entry-glyph";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import type { DatePick } from "../editor/move-to-date-picker";
import { QuietButton } from "../shared/quiet-button";
import { openHomeAt } from "../app/router";
import { SectionHeader } from "../shared/section-header";
import { TabPage } from "../shared/tab-page";
import { canMove, filedLabel, taskSections } from "../libs/entries/task-queries";
import { startReview } from "../libs/entries/task-review";
import type { TaskReview } from "../libs/entries/task-review";
import { TaskReviewSheet } from "./task-review-sheet";
import { useListedTasks } from "./use-listed-tasks";
import type { ListedTask, TaskEntry } from "../libs/entries/task-queries";

const taskText = cva("min-w-0 flex-1 wrap-anywhere text-body", {
  variants: {
    status: {
      complete: "text-text-muted",
      incomplete: "",
    },
  },
});

export function TasksView() {
  const today = useToday();
  const { deleteEntry, moveEntryToDay, updateEntry } = useEntryActions();
  const [keptIds, setKeptIds] = useState<readonly EntryID[]>([]);
  const [movingTask, setMovingTask] = useState<TaskEntry | null>(null);
  const [pastOpen, setPastOpen] = useState(false);
  const [review, setReview] = useState<TaskReview | null>(null);
  const tasks = useListedTasks(keptIds);

  const toggle = (task: TaskEntry) => {
    if (!keptIds.includes(task.id)) setKeptIds([...keptIds, task.id]);
    save(updateEntry(task.id, [{ kind: "tick" }]));
  };
  const actions: TaskActions = {
    onToggle: toggle,
    onMoveToDate: setMovingTask,
    onDelete: (task) => save(deleteEntry(task.id)),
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

  const { today: todays, past, upcoming } = taskSections(tasks, today);
  const pastStillOpen = past.filter(({ task }) => task.status === "incomplete").length;
  const empty = todays.length === 0 && past.length === 0 && upcoming.length === 0;

  return (
    <TabPage title="Tasks" className="gap-6">
      {empty ? (
        <EmptyState
          icon={ListChecksIcon}
          title="No open tasks"
          detail="Tasks you add show up here until they're done."
        />
      ) : null}
      {todays.length > 0 ? (
        <TaskSection
          title="Today"
          detail={formatCalendarDate(today, { month: "long", weekday: true, now: today })}
        >
          <FiledTasks tasks={todays} today={today} actions={actions} />
        </TaskSection>
      ) : null}
      {past.length > 0 ? (
        <TaskSection
          title="Past"
          detail={pastStillOpen > 0 ? `${pastStillOpen} still open` : undefined}
          action={
            pastStillOpen > 0 ? (
              <Button intent="secondary" size="xs" onClick={() => setReview(startReview(past))}>
                Review
              </Button>
            ) : null
          }
        >
          {/* Folded each time Tasks opens, so old tasks don't crowd out today's. */}
          <Collapsible open={pastOpen} onOpenChange={setPastOpen}>
            <CollapsibleTrigger className="px-4 py-3">
              {pastOpen ? "Hide" : `Show ${plural(past.length, "task")}`}
            </CollapsibleTrigger>
            <CollapsiblePanel className="border-t border-border">
              <FiledTasks tasks={past} today={today} actions={actions} />
            </CollapsiblePanel>
          </Collapsible>
        </TaskSection>
      ) : null}
      {upcoming.length > 0 ? (
        <TaskSection title="Upcoming">
          <FiledTasks tasks={upcoming} today={today} actions={actions} />
        </TaskSection>
      ) : null}
      <MoveToDatePicker datePick={datePick} today={today} />
      <TaskReviewSheet
        review={review}
        today={today}
        onChange={setReview}
        onClose={() => setReview(null)}
      />
    </TabPage>
  );
}

type TaskActions = {
  onToggle: (task: TaskEntry) => void;
  onMoveToDate: (task: TaskEntry) => void;
  onDelete: (task: TaskEntry) => void;
};

function TaskSection({
  title,
  detail,
  action,
  children,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <SectionHeader title={title} detail={detail} action={action} />
      <Card>{children}</Card>
    </section>
  );
}

function FiledTasks({
  tasks,
  today,
  actions,
}: {
  tasks: ListedTask[];
  today: Date;
  actions: TaskActions;
}) {
  return (
    <div className="divide-y divide-border">
      {[...Map.groupBy(tasks, ({ task }) => task.date)].map(([date, filedTasks]) => {
        const label = filedLabel(date, today);
        return (
          <div key={date} className="px-4 py-3">
            {label ? (
              <h3 className="mb-1">
                <TextButton
                  tone="muted"
                  // Padding, not the 44px touch area, which would cover the first task.
                  className="text-caption font-medium pointer-coarse:-my-1.5 pointer-coarse:py-1.5 pointer-coarse:before:content-none"
                  aria-label={`${label}: open in Home`}
                  onClick={() => openHomeAt(date)}
                >
                  {label}
                </TextButton>
              </h3>
            ) : null}
            <ul className="flex flex-col gap-1">
              {filedTasks.map((listed) => (
                <TaskRow key={listed.task.id} listed={listed} {...actions} />
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function TaskRow({
  listed: { task, parentText, hasChildren },
  onToggle,
  onMoveToDate,
  onDelete,
}: TaskActions & { listed: ListedTask }) {
  return (
    <li className="flex items-start gap-1">
      <TaskCheckbox status={task.status} onToggle={() => onToggle(task)} />
      <Menu>
        <MenuTrigger render={<QuietButton className={taskText({ status: task.status })} />}>
          {parentText ? <span className="text-text-muted">{parentText} › </span> : null}
          {task.text}
        </MenuTrigger>
        <MenuPopup className="min-w-45!">
          <MenuItem disabled={!canMove(task)} onClick={() => onMoveToDate(task)}>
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
