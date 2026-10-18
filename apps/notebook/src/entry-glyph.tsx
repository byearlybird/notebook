import { CheckCircleIcon, CircleHalfIcon, CircleIcon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import type { TaskStatus } from "./entries/entry-schema.ts";

/*
 * The marks that lead a row. A task's is a checkbox, since checking things off
 * is the action you repeat. A note's bullet folds its children away if it has
 * any; turning a note into a task is left to the toolbar and the keyboard. A
 * mood's half circle is only a mark, so a mood, like a task, always shows its children.
 *
 * Both buttons keep focus in the input on press, so neither commits the row
 * being edited or settles a draft. On a touch screen their hit area grows to
 * the row's height and to the gaps either side, short of the text.
 */

/** A folded note's bullet wears a ring, so the hidden children are never a surprise. */
const bullet = cva("size-1 rounded-full bg-current", {
  variants: {
    collapsed: {
      true: "ring-4 ring-border-strong",
      false: "",
    },
  },
  defaultVariants: { collapsed: false },
});

export function TaskCheckbox({ status, onToggle }: { status: TaskStatus; onToggle: () => void }) {
  const complete = status === "complete";
  return (
    <button
      type="button"
      aria-label={complete ? "Completed. Click to reopen." : "Click to complete."}
      aria-pressed={complete}
      className="relative mt-2 w-4 shrink-0 rounded-content pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
    >
      {complete ? <CheckCircleIcon weight="fill" /> : <CircleIcon />}
    </button>
  );
}

/** A note with children: the bullet shows and hides them. */
export function FoldBullet({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-content pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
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

export function MoodMark() {
  return (
    <span
      aria-hidden
      className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
    >
      <CircleHalfIcon className="rotate-90" />
    </span>
  );
}
