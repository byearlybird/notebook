import { CircleNotchIcon, SparkleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { EntryID } from "../entries/entry-schema.ts";
import { ToolButton } from "../editor/tool-button.tsx";
import { useExtraction } from "./extraction.ts";

/**
 * Pulls the tasks and moods out of a note's text, and its key points when
 * it's long, and files them beneath it.
 * It spins while the ai service works and turns into a warning, whose label
 * says what went wrong, when that fails; pressing it again retries.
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
    icon = <CircleNotchIcon className="animate-spin motion-reduce:animate-none" />;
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
