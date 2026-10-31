import { SparkleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Working } from "@studio/ui";
import type { EntryID } from "@studio/notebook-core/entries/entry-schema";
import { ToolButton } from "../editor/tool-button";
import { useExtraction } from "./extraction";

/**
 * Pulls the tasks and moods out of a note's text, and its key points when
 * it's long, and files them beneath it.
 * It shows the working scribble while the ai service works and turns into a
 * warning, whose label says what went wrong, when that fails; pressing it
 * again retries.
 * `onExtract` is the toolbar's, shared with the row's shortcut for it.
 */
export function ExtractButton({
  entryId,
  onExtract,
}: {
  entryId: EntryID;
  onExtract?: () => void;
}) {
  const extraction = useExtraction(entryId);
  const working = extraction?.kind === "working";

  let label = "Pull out key points, tasks and moods";
  let icon = <SparkleIcon />;
  if (extraction?.kind === "working") {
    label = "Pulling out key points, tasks and moods…";
    // The button's label already says what's happening, so the scribble stays
    // out of the accessibility tree rather than announcing "Working" as well.
    // It's a line tall by default; size it like the toolbar's other icons.
    icon = <Working aria-hidden className="[&>svg]:size-4" />;
  } else if (extraction?.kind === "failed") {
    label = extraction.message;
    icon = <WarningCircleIcon className="text-danger" />;
  }

  return (
    <ToolButton
      tool="extract"
      label={label}
      aria-busy={working}
      disabled={working || !onExtract}
      onClick={onExtract}
    >
      {icon}
    </ToolButton>
  );
}
