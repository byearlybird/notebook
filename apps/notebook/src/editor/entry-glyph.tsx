import { CheckCircleIcon, CircleIcon, XCircleIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { impactFeedback } from "@tauri-apps/plugin-haptics";
import { cva } from "class-variance-authority";
import type { TaskStatus } from "../entries/entry-schema";

/*
 * The marks that lead a row. A task's is a checkbox, since checking things off
 * is the action you repeat, so a task folds only from the toolbar. A note's
 * bullet folds its children away if it has any; turning one into a task is
 * left to the toolbar and the keyboard.
 *
 * Both buttons keep focus in the input on press, so neither commits the row
 * being edited. On a touch screen their hit area grows to
 * the row's height and to the gaps either side, short of the text.
 */

/** A folded mark wears a ring, so the hidden children are never a surprise. */
const bullet = cva("size-1.5 rounded-full bg-current", {
  variants: {
    collapsed: {
      true: "ring-4 ring-border-strong",
      false: "",
    },
  },
  defaultVariants: { collapsed: false },
});

/** A thinner ring than the bullet's, so a folded checkbox and a folded note come out about the same size. */
const foldRing = cva("shrink-0 rounded-full", {
  variants: {
    collapsed: {
      true: "ring-2 ring-border-strong",
      false: "",
    },
  },
  defaultVariants: { collapsed: false },
});

const TASK_ICON: Record<TaskStatus, Icon> = {
  incomplete: CircleIcon,
  complete: CheckCircleIcon,
  cancelled: XCircleIcon,
};

const TASK_CHECKBOX_LABEL: Record<TaskStatus, string> = {
  incomplete: "Click to complete.",
  complete: "Completed. Click to reopen.",
  cancelled: "Cancelled. Click to reopen.",
};

/** A task's mark for its status, filled once it's settled. */
export function TaskStatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const TaskIcon = TASK_ICON[status];
  return <TaskIcon weight={status === "incomplete" ? "regular" : "fill"} className={className} />;
}

/** Tapping completes an open task and reopens a complete or cancelled one. */
export function TaskCheckbox({
  status,
  collapsed = false,
  onToggle,
}: {
  status: TaskStatus;
  /** Folded from the toolbar: the checkbox already toggles status, so it can't also fold. */
  collapsed?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={TASK_CHECKBOX_LABEL[status]}
      aria-pressed={status !== "incomplete"}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        void impactFeedback("light");
        onToggle();
      }}
    >
      <TaskStatusIcon
        status={status}
        // A size up from the row's text, so the circle matches a folded bullet's ring.
        className={foldRing({ collapsed, className: "size-4.5" })}
      />
    </button>
  );
}

/** A note with children: its mark shows and hides them. */
export function FoldBullet({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
    >
      <span className={bullet({ collapsed })} />
    </button>
  );
}

/** A note with nothing to fold: only a mark. */
export function NoteBullet() {
  return (
    <span
      aria-hidden
      className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
    >
      <span className={bullet()} />
    </span>
  );
}
