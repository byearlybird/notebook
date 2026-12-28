import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import type { ComponentPropsWithRef } from "react";
import type { TaskStatus } from "../libs/entries/entry-schema";

const bullet = cva("size-1.5 rounded-full bg-current", {
  variants: {
    collapsed: {
      true: "ring-4 ring-border-strong",
      false: "",
    },
  },
  defaultVariants: { collapsed: false },
});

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
};

const TASK_CHECKBOX_LABEL: Record<TaskStatus, string> = {
  incomplete: "Click to complete.",
  complete: "Completed. Click to reopen.",
};

export function TaskStatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const TaskIcon = TASK_ICON[status];
  return <TaskIcon weight={status === "complete" ? "fill" : "regular"} className={className} />;
}

function GlyphButton(props: Omit<ComponentPropsWithRef<"button">, "className" | "onMouseDown">) {
  return (
    <button
      {...props}
      type="button"
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-detail pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      // Keeps focus in the edited row's input, so pressing doesn't commit the row
      onMouseDown={(event) => event.preventDefault()}
    />
  );
}

export function TaskCheckbox({
  status,
  collapsed = false,
  onToggle,
}: {
  status: TaskStatus;
  collapsed?: boolean;
  onToggle: () => void;
}) {
  return (
    <GlyphButton
      aria-label={TASK_CHECKBOX_LABEL[status]}
      aria-pressed={status === "complete"}
      onClick={onToggle}
    >
      <TaskStatusIcon status={status} className={foldRing({ collapsed, className: "size-4.5" })} />
    </GlyphButton>
  );
}

export function FoldBullet({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <GlyphButton
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      onClick={onToggle}
    >
      <span className={bullet({ collapsed })} />
    </GlyphButton>
  );
}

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
