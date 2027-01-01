import { ChevronDownIcon, ChevronRightIcon, PinIcon, SquareIcon } from "lucide-react";
import type { LucideProps } from "lucide-react";
import { SquareCheckSolidIcon } from "../shared/solid-icons";
import { cx } from "class-variance-authority";
import type { ComponentProps, ComponentType } from "react";
import type { TaskStatus } from "../libs/entries/entry-schema";
import { platform } from "../platform/platform";

const TASK_ICON: Record<TaskStatus, ComponentType<LucideProps>> = {
  incomplete: SquareIcon,
  complete: SquareCheckSolidIcon,
};

const TASK_CHECKBOX_LABEL: Record<TaskStatus, string> = {
  incomplete: "Click to complete.",
  complete: "Completed. Click to reopen.",
};

export function TaskStatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const TaskIcon = TASK_ICON[status];
  return <TaskIcon className={className} />;
}

/**
 * Drawn as small as the text beside it, so `before` carries the press area: 28px for a cursor, and on
 * a touch screen 44px wide by the 36px between rows, so it never takes a press meant for the next.
 *
 * A press keeps focus in the edited row's input, so it doesn't commit the row.
 */
function GlyphButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      {...props}
      type="button"
      className={cx(
        "relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none before:absolute",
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
      className="mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail text-text-muted transition-colors hover:text-text before:-inset-1.5 pointer-coarse:before:-inset-y-2.5 pointer-coarse:before:-right-3 pointer-coarse:before:-left-4"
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
  const FoldIcon = collapsed ? ChevronRightIcon : ChevronDownIcon;
  return (
    <GlyphButton
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className="ml-2 inline-flex h-4.5 items-center rounded-control px-1.5 align-middle text-text-muted transition-colors hover:text-text aria-[expanded=false]:bg-border before:-inset-x-0.5 before:-inset-y-1.25 pointer-coarse:before:-inset-y-2.25 pointer-coarse:before:-right-4 pointer-coarse:before:-left-1"
      onClick={(event) => {
        // It sits in the row's text, where a click opens the row for editing.
        event.stopPropagation();
        onToggle();
      }}
    >
      <FoldIcon strokeWidth={2} className="size-3" />
    </GlyphButton>
  );
}

export function PinButton({ onUnpin }: { onUnpin: () => void }) {
  return (
    <GlyphButton
      aria-label="Unpin"
      className="mt-2 mr-2 flex size-4 shrink-0 items-center justify-center rounded-detail text-accent transition-opacity hover:opacity-70 before:-inset-1.5 pointer-coarse:before:-inset-x-3.5 pointer-coarse:before:-inset-y-2.5"
      onClick={onUnpin}
    >
      <PinIcon className="size-4 fill-current" />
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
