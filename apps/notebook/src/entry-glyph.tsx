import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react";
import type { Content } from "./entries/entry-model.ts";

/**
 * The leading slot. A task's glyph is a checkbox, since checking things off is
 * the action you repeat. A note's glyph turns it into a task, and previews the
 * checkbox on hover so the click is never a surprise; going back to a note is
 * left to the keyboard, so a stray click can't undo a task.
 */
export function EntryGlyph({
  content,
  onMakeTask,
  onToggleStatus,
}: {
  content: Content;
  onMakeTask: () => void;
  onToggleStatus: () => void;
}) {
  if (content.kind !== "task") {
    return (
      // On a touch screen the hit area grows to the row's height and to the gaps
      // either side, short of the drag handle and the text.
      <button
        type="button"
        aria-label="Note. Click to make a task."
        className="group/glyph relative mt-2 flex h-4 w-4 pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 shrink-0 items-center justify-center rounded-content text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        // Keep focus in the input so converting a draft never settles it.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onMakeTask}
      >
        <span
          aria-hidden
          className="size-1 rounded-full bg-current transition-opacity group-hover/glyph:opacity-0 group-focus-visible/glyph:opacity-0 motion-reduce:transition-none"
        />
        <CircleIcon
          aria-hidden
          className="absolute text-text-disabled opacity-0 transition-opacity group-hover/glyph:opacity-100 group-focus-visible/glyph:opacity-100 motion-reduce:transition-none"
        />
      </button>
    );
  }

  const complete = content.status === "complete";

  return (
    <button
      type="button"
      aria-label={complete ? "Completed. Click to reopen." : "Click to complete."}
      aria-pressed={complete}
      className="relative mt-2 w-4 shrink-0 rounded-content pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:-right-3 pointer-coarse:before:-left-1 text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      // Keep focus in the input so checking a draft off never settles it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggleStatus}
    >
      {complete ? <CheckCircleIcon weight="fill" /> : <CircleIcon />}
    </button>
  );
}
