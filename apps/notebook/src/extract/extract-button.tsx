import { CircleNotchIcon, SparkleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import type { MouseEvent } from "react";
import type { EntryID } from "../entries/entry-schema.ts";
import { useEntryActions } from "../entries/use-notebook.ts";
import { extractInto, useExtraction } from "./extraction.ts";

/** Leaving the row's textarea commits it, so a press here must not take focus from it. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * Pulls the tasks and moods out of a note's text, and its key points when
 * it's long, and files them beneath it.
 * It spins while the ai service works and turns into a warning, whose label
 * says what went wrong, when that fails; pressing it again retries.
 */
export function ExtractButton({ entryId, text }: { entryId: EntryID; text: string }) {
  const { appendChildren } = useEntryActions();
  const extraction = useExtraction(entryId);
  const working = extraction?.kind === "working";

  let label = "Pull out key points, tasks and moods";
  let icon = <SparkleIcon />;
  if (extraction?.kind === "working") {
    label = "Pulling out key points, tasks and moods…";
    icon = <CircleNotchIcon className="animate-spin motion-reduce:animate-none" />;
  } else if (extraction?.kind === "failed") {
    label = extraction.message;
    icon = <WarningCircleIcon className="text-danger" />;
  }

  return (
    <Button
      intent="ghost"
      size="icon"
      aria-label={label}
      title={label}
      aria-busy={working}
      disabled={working || text.trim() === ""}
      onMouseDown={keepFocus}
      onClick={() => void extractInto(entryId, text, appendChildren)}
    >
      {icon}
    </Button>
  );
}
