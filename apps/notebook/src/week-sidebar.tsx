import { PlusIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { addDays, formatDateRange, localDayKey, startOfWeek } from "@studio/utils";
import { useEffect, useEffectEvent, useId, useRef } from "react";
import { EntryArea } from "./entry-area.tsx";
import type { EntryNode } from "./entries/entry-model.ts";
import { useEntryEditor } from "./use-entry-editor.ts";

type WeekEntriesProps = { weekStart: Date; nodes: EntryNode[]; today: Date };

export function WeekSidebar(props: WeekEntriesProps) {
  return (
    <aside
      aria-label="Week entries"
      className="h-full w-72 shrink-0 overflow-y-auto border-l border-border bg-surface px-4 pt-4 pb-6 pointer-coarse:px-5 max-lg:hidden"
    >
      <WeekEntries {...props} />
    </aside>
  );
}

/** The week's own entries, shown in the sidebar on a wide screen and in a sheet on a narrow one. */
export function WeekEntries({ weekStart, nodes, today }: WeekEntriesProps) {
  const { actions, draft, editing } = useEntryEditor("week");
  // Both the sidebar and the phone sheet can be mounted at once.
  const headingId = useId();
  const weekKey = localDayKey(weekStart);
  const previousWeekKeyRef = useRef(weekKey);
  const draftWeekKey = draft ? localDayKey(startOfWeek(draft.date)) : null;
  const settleOpenEntry = useEffectEvent(() => {
    actions.settleDraft();
    actions.commitEntry();
  });

  useEffect(() => {
    if (previousWeekKeyRef.current === weekKey) return;
    settleOpenEntry();
    previousWeekKeyRef.current = weekKey;
  }, [weekKey]);

  // The phone sheet unmounts this when swiped away; what was typed is kept.
  useEffect(() => () => settleOpenEntry(), []);

  return (
    <section aria-labelledby={headingId}>
      <header className="mb-1 flex items-center gap-2 py-2">
        <h2
          id={headingId}
          className="font-display text-caption font-medium text-text-muted uppercase"
        >
          This week
        </h2>
        <p className="text-micro text-text-disabled">
          {formatDateRange(weekStart, addDays(weekStart, 6), { now: today })}
        </p>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="Add entry this week"
          onClick={() => actions.startDraft(weekStart)}
        >
          <PlusIcon />
        </Button>
      </header>
      <EntryArea
        date={weekStart}
        dayKey={weekKey}
        nodes={nodes}
        editing={editing}
        draft={draftWeekKey === weekKey ? draft : null}
        actions={actions}
        period="week"
      />
    </section>
  );
}
