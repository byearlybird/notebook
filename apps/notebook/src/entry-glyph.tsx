import { CheckCircleIcon, CircleHalfIcon, CircleIcon } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
import type { EntryKind, TaskStatus } from "./entries/entry-schema.ts";

/*
 * The marks that lead a row. A task's is a checkbox, since checking things off
 * is the action you repeat, so a task always shows its children. A note's
 * bullet and a mood's half circle fold their children away if they have any;
 * turning one into a task is left to the toolbar and the keyboard.
 *
 * Both buttons keep focus in the input on press, so neither commits the row
 * being edited or settles a draft. On a touch screen their hit area grows to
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

/** A thinner ring than the bullet's, so a folded mood and a folded note come out about the same size. */
const moodHalf = cva("size-3 shrink-0 rotate-90 rounded-full", {
  variants: {
    collapsed: {
      true: "ring-2 ring-border-strong",
      false: "",
    },
  },
  defaultVariants: { collapsed: false },
});

function MoodHalf({ collapsed = false }: { collapsed?: boolean }) {
  return <CircleHalfIcon className={moodHalf({ collapsed })} />;
}

export function TaskCheckbox({ status, onToggle }: { status: TaskStatus; onToggle: () => void }) {
  const complete = status === "complete";
  return (
    <button
      type="button"
      aria-label={complete ? "Completed. Click to reopen." : "Click to complete."}
      aria-pressed={complete}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-content pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
    >
      {/* A size up from the row's text, so the circle matches a folded bullet's ring. */}
      {complete ? (
        <CheckCircleIcon weight="fill" className="size-4.5 shrink-0" />
      ) : (
        <CircleIcon className="size-4.5 shrink-0" />
      )}
    </button>
  );
}

/** A note or mood with children: its mark shows and hides them. */
export function FoldBullet({
  kind,
  collapsed,
  onToggle,
}: {
  kind: Exclude<EntryKind, "task">;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Expand" : "Collapse"}
      className="relative mt-2 flex size-4 shrink-0 items-center justify-center rounded-content pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
    >
      {kind === "mood" ? (
        <MoodHalf collapsed={collapsed} />
      ) : (
        <span className={bullet({ collapsed })} />
      )}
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

/** A mood with nothing to fold: only a mark. */
export function MoodMark() {
  return (
    <span
      aria-hidden
      className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
    >
      <MoodHalf />
    </span>
  );
}
