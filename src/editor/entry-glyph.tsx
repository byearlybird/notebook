import { CaretDownIcon, CaretRightIcon, CheckSquareIcon, SquareIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import type { MouseEvent } from "react";
import type { TaskStatus } from "../libs/entries/entry-schema";

const foldButton = cva(
  "relative ml-2 inline-flex h-4.5 items-center rounded-control px-1.5 align-middle text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1",
  {
    variants: {
      fold: {
        collapsed: "bg-border",
        open: "",
      },
    },
  },
);

const TASK_ICON: Record<TaskStatus, Icon> = {
  incomplete: SquareIcon,
  complete: CheckSquareIcon,
};

const TASK_CHECKBOX_LABEL: Record<TaskStatus, string> = {
  incomplete: "Click to complete.",
  complete: "Completed. Click to reopen.",
};

export function TaskStatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const TaskIcon = TASK_ICON[status];
  return <TaskIcon weight={status === "complete" ? "fill" : "regular"} className={className} />;
}

/** Keeps focus in the edited row's input, so pressing doesn't commit the row. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

export function TaskCheckbox({ status, onToggle }: { status: TaskStatus; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label={TASK_CHECKBOX_LABEL[status]}
      aria-pressed={status === "complete"}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={keepFocus}
      onClick={onToggle}
    >
      <TaskStatusIcon status={status} className="size-4.5 shrink-0" />
    </button>
  );
}

export function FoldButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const FoldIcon = collapsed ? CaretRightIcon : CaretDownIcon;
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className={foldButton({ fold: collapsed ? "collapsed" : "open" })}
      onMouseDown={keepFocus}
      onClick={(event) => {
        // It sits in the row's text, where a click opens the row for editing.
        event.stopPropagation();
        onToggle();
      }}
    >
      <FoldIcon weight="bold" className="size-3" />
    </button>
  );
}

export function NoteBullet() {
  return (
    <span
      aria-hidden
      className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
    >
      <span className="size-1.5 rounded-full bg-current" />
    </span>
  );
}
