import { CaretLeftIcon } from "@phosphor-icons/react";
import {
  Button,
  Sheet,
  SheetBar,
  SheetCloseButton,
  SheetHeader,
  SheetPopup,
  TextButton,
  useIsDesktop,
} from "@byearlybird/ui";
import { cva } from "class-variance-authority";
import { useState } from "react";
import { save } from "../shared/save";
import { useLastRead } from "../shared/use-last-read";
import { localDayFromKey } from "../utils/date";
import { useEntryActions } from "../use-notebook";
import { MonthCalendar } from "../shared/month-calendar";
import { canMove, filedLabel } from "../libs/entries/task-queries";
import { currentTask, moveTheRest, recordOutcome, tallyReview } from "../libs/entries/task-review";
import type { ReviewOutcome, TaskReview } from "../libs/entries/task-review";

type Screen = "task" | "pickDate";

type ProgressStep = "done" | "current" | "ahead";

const progressStep = cva("h-1 flex-1 rounded-control", {
  variants: {
    step: { done: "bg-accent", current: "bg-text", ahead: "bg-border-strong" },
  },
});

function stepAt(index: number, at: number): ProgressStep {
  if (index < at) return "done";
  if (index === at) return "current";
  return "ahead";
}

/** Null `review` closes the sheet. */
export function TaskReviewSheet({
  review,
  today,
  onChange,
  onClose,
}: {
  review: TaskReview | null;
  today: Date;
  onChange: (review: TaskReview) => void;
  onClose: () => void;
}) {
  const isDesktop = useIsDesktop();
  const [screen, setScreen] = useState<Screen>("task");
  // Kept after the review ends, so the sheet doesn't empty out as it animates closed.
  const shown = useLastRead(review ?? undefined);
  const pickingDate = screen === "pickDate" && shown !== undefined && currentTask(shown) !== null;

  return (
    <Sheet
      open={review !== null}
      onOpenChange={(open) => {
        if (open) return;
        setScreen("task");
        onClose();
      }}
    >
      <SheetPopup>
        {pickingDate ? (
          <SheetBar title="Move to date">
            <Button
              intent="ghost"
              size="icon-sm"
              aria-label="Back to the task"
              onClick={() => setScreen("task")}
            >
              <CaretLeftIcon />
            </Button>
          </SheetBar>
        ) : (
          <SheetHeader title="Review past tasks" />
        )}
        {isDesktop ? <SheetCloseButton /> : null}
        {shown ? (
          <ReviewBody
            review={shown}
            screen={screen}
            today={today}
            onScreen={setScreen}
            onChange={onChange}
            onClose={onClose}
          />
        ) : null}
      </SheetPopup>
    </Sheet>
  );
}

function ReviewBody({
  review,
  screen,
  today,
  onScreen,
  onChange,
  onClose,
}: {
  review: TaskReview;
  screen: Screen;
  today: Date;
  onScreen: (screen: Screen) => void;
  onChange: (review: TaskReview) => void;
  onClose: () => void;
}) {
  const { deleteEntry, moveEntriesToDay, moveEntryToDay, updateEntry } = useEntryActions();
  const listed = currentTask(review);
  const at = review.outcomes.length;

  // One task needs no progress bar: "1 of 1" on the card already says it.
  const progress =
    review.queue.length > 1 ? (
      <div className="mb-4 flex gap-1" aria-hidden="true">
        {review.queue.map(({ task }, index) => (
          <span key={task.id} className={progressStep({ step: stepAt(index, at) })} />
        ))}
      </div>
    ) : null;

  if (!listed) {
    const { moved, closed, skipped } = tallyReview(review);
    return (
      <>
        {progress}
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <p className="text-heading">{skipped === 0 ? "Past is clear" : "All reviewed"}</p>
          <p className="text-label text-text-muted">
            {moved} moved · {closed} closed · {skipped} skipped
          </p>
          <Button intent="secondary" className="mt-4 w-full" onClick={onClose}>
            Back to tasks
          </Button>
        </div>
      </>
    );
  }

  const { task, parentText, hasChildren } = listed;
  const advance = (outcome: ReviewOutcome) => {
    onScreen("task");
    onChange(recordOutcome(review, outcome));
  };
  const moveTo = (date: Date) => {
    save(moveEntryToDay(task.id, date));
    advance("moved");
  };
  const complete = () => {
    save(updateEntry(task.id, [{ kind: "setStatus", status: "complete" }]));
    advance("closed");
  };
  const remove = () => {
    save(deleteEntry(task.id));
    advance("closed");
  };
  const moveRest = () => {
    const { review: ended, moving } = moveTheRest(review);
    save(
      moveEntriesToDay(
        moving.map(({ id }) => id),
        today,
      ),
    );
    onChange(ended);
  };

  if (screen === "pickDate") {
    return (
      <>
        {progress}
        <MonthCalendar
          selectedDate={localDayFromKey(task.date)}
          today={today}
          onSelectDate={moveTo}
        />
      </>
    );
  }

  const movable = canMove(task);
  return (
    <>
      {progress}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 rounded-content border border-border bg-bg px-4 py-4">
          <p className="text-caption font-medium text-text-muted">
            {filedLabel(task.date, today) ?? "Today"} · {at + 1} of {review.queue.length}
          </p>
          <p className="text-heading wrap-anywhere">{task.text}</p>
          {parentText ? (
            <p className="text-label text-text-muted">
              Under {parentText}, so it moves with that entry
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button intent="secondary" disabled={!movable} onClick={() => moveTo(today)}>
            Move to today
          </Button>
          <Button intent="secondary" disabled={!movable} onClick={() => onScreen("pickDate")}>
            Move to date…
          </Button>
          <Button onClick={complete}>Complete</Button>
          <Button intent="outline-danger" disabled={hasChildren} onClick={remove}>
            Delete
          </Button>
        </div>
        <div className="flex justify-between">
          <TextButton tone="muted" onClick={() => advance("skipped")}>
            Skip
          </TextButton>
          <TextButton tone="muted" onClick={moveRest}>
            Move the rest to today
          </TextButton>
        </div>
      </div>
    </>
  );
}
