import { PlusIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { localDayKey } from "@studio/utils";
import { useId, useRef } from "react";
import { EntryEditor } from "../editor/entry-editor";
import type { EntryEditorHandle } from "../editor/entry-editor";
import type { EntryNode } from "@studio/notebook-core/entries/entry-model";
import { MoveToDatePicker } from "../editor/move-to-date-picker";
import { useListEditing } from "../editor/use-list-editing";

type PinnedEntriesProps = { nodes: EntryNode[]; today: Date };

/**
 * Every pinned entry, whichever day is on screen, shown in Home's sidebar on a
 * wide screen and in a sheet on a narrow one. Each also stays on its own day.
 * A row typed at Pinned's top level is pinned, so what's typed there stays there.
 */
export function PinnedEntries({ nodes, today }: PinnedEntriesProps) {
  const editing = useListEditing();
  const editorRef = useRef<EntryEditorHandle>(null);
  // Both the sidebar and the phone sheet can be mounted at once.
  const headingId = useId();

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
          onClick={() => editorRef.current?.addEntryAtEnd()}
        >
          <PlusIcon />
        </Button>
      </header>
      {/* The editor stays mounted while empty, so an entry can still be dragged in to pin it. */}
      <div className="relative">
        {nodes.length === 0 ? (
          <p className="pointer-events-none absolute inset-0 flex items-center text-caption text-text-disabled">
            Pin an entry to keep it here.
          </p>
        ) : null}
        <EntryEditor
          ref={editorRef}
          list="pinned"
          dayKey={localDayKey(today)}
          label="Pinned entries"
          nodes={nodes}
          editing={editing}
        />
      </div>
      <MoveToDatePicker datePick={editing.datePick} today={today} />
    </section>
  );
}
