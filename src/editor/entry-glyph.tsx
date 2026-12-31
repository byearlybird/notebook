import {
  CaretDownIcon,
  CaretRightIcon,
  CheckSquareIcon,
  PushPinIcon,
  SquareIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { cx } from "class-variance-authority";
import type { ComponentProps } from "react";
import type { TaskStatus } from "../libs/entries/entry-schema";
import { platform } from "../platform/platform";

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

/** A press keeps focus in the edited row's input, so it doesn't commit the row. */
function GlyphButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      {...props}
      type="button"
      className={cx(
        "relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none pointer-coarse:before:absolute",
        className,
      )}
      onMouseDown={(event) => event.preventDefault()}
    />
  );
}

export function TaskCheckbox({ status, onToggle }: { status: TaskStatus; onToggle: () => void }) {
  return (
    <GlyphButton
      aria-label={TASK_CHECKBOX_LABEL[status]}
      aria-pressed={status === "complete"}
      className="mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail text-text-muted transition-colors hover:text-text pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1"
      onClick={() => {
        platform.tapFeedback();
        onToggle();
      }}
    >
      <TaskStatusIcon status={status} className="size-4.5 shrink-0" />
    </GlyphButton>
  );
}

export function FoldButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const FoldIcon = collapsed ? CaretRightIcon : CaretDownIcon;
  return (
    <GlyphButton
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className="ml-2 inline-flex h-4.5 items-center rounded-control px-1.5 align-middle text-text-muted transition-colors hover:text-text aria-[expanded=false]:bg-border pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1"
      onClick={(event) => {
        // It sits in the row's text, where a click opens the row for editing.
        event.stopPropagation();
        onToggle();
      }}
    >
      <FoldIcon weight="bold" className="size-3" />
    </GlyphButton>
  );
}

export function PinButton({ onUnpin }: { onUnpin: () => void }) {
  return (
    <GlyphButton
      aria-label="Unpin"
      className="mt-2 mr-2 flex size-4 shrink-0 items-center justify-center rounded-detail text-accent transition-opacity hover:opacity-70 pointer-coarse:before:-inset-2"
      onClick={onUnpin}
    >
      <PushPinIcon weight="fill" className="size-4" />
    </GlyphButton>
  );
}

export function NoteDot() {
  return <span className="size-1.5 rounded-full bg-current" />;
}

export function NoteBullet() {
  return (
    <span
      aria-hidden
      className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
    >
      <NoteDot />
    </span>
  );
}
