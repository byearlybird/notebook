import { PlusIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { useEffect, useEffectEvent, useId } from "react";
import { EntryArea } from "../editor/entry-area";
import type { EntryNode } from "../entries/entry-model";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import { useDatePick } from "../editor/use-date-pick";
import { useEntryEditor } from "../editor/use-entry-editor";

type PinnedEntriesProps = { nodes: EntryNode[]; today: Date };

/**
 * Every pinned entry, whichever day is on screen, shown in Home's sidebar on a
 * wide screen and in a sheet on a narrow one. Each also stays on its own day.
 */
export function PinnedEntries({ nodes, today }: PinnedEntriesProps) {
  const editor = useEntryEditor("pinned", nodes);
  const { dispatch } = editor;
  const { datePick, pickDateFor } = useDatePick(dispatch);
  // Both the sidebar and the phone sheet can be mounted at once.
  const headingId = useId();
  const commitOpenEntry = useEffectEvent(() => dispatch({ kind: "commit" }));

  // The phone sheet unmounts this when swiped away; what was typed is kept.
  useEffect(() => () => commitOpenEntry(), []);

  return (
    <section aria-labelledby={headingId}>
      <header className="mb-1 flex items-center gap-2 py-2">
        <h2 id={headingId} className="text-caption font-medium text-text-muted uppercase">
          Pinned
        </h2>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="Add pinned entry today"
          onClick={() =>
            dispatch({
              kind: "add",
              date: today,
              parentId: null,
              entryKind: "lastChosen",
              position: { kind: "end" },
            })
          }
        >
          <PlusIcon />
        </Button>
      </header>
      {/* The list stays mounted while empty, so an entry can still be dragged in to pin it. */}
      <div className="relative">
        {nodes.length === 0 ? (
          <p className="pointer-events-none absolute inset-0 flex items-center text-caption text-text-disabled">
            Pin an entry to keep it here.
          </p>
        ) : null}
        <EntryArea nodes={nodes} editor={editor} onPickDate={pickDateFor} list="pinned" />
      </div>
      <MoveToDatePicker datePick={datePick} today={today} />
    </section>
  );
}
