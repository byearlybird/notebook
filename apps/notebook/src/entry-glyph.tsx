import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react";
import type { Content } from "./entries.ts";

/**
 * The leading slot. A task's glyph is a checkbox, since checking things off is
 * the action you repeat; a note has no actionable status, so its glyph is a
 * label rather than a control.
 */
export function EntryGlyph({
  content,
  onToggleStatus,
}: {
  content: Content;
  onToggleStatus: () => void;
}) {
  if (content.type !== "task") {
    return (
      <span
        aria-hidden
        className="mt-2 flex size-4 shrink-0 items-center justify-center text-text-muted"
      >
        <span className="size-1 rounded-full bg-current" />
      </span>
    );
  }

  const complete = content.status === "complete";

  return (
    <button
      type="button"
      aria-label={complete ? "Completed. Click to reopen." : "Click to complete."}
      aria-pressed={complete}
      className="mt-2 w-4 shrink-0 rounded-content text-text-muted transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      // Keep focus in the input so checking a draft off never settles it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggleStatus}
    >
      {complete ? <CheckCircleIcon weight="fill" /> : <CircleIcon />}
    </button>
  );
}
