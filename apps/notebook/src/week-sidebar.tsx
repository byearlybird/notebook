import { PlusIcon } from "@phosphor-icons/react";
import { Button } from "@studio/ui";
import { addDays, formatDateRange, localDayFromKey, localDayKey, startOfWeek } from "@studio/utils";
import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import { EntryArea } from "./entry-area.tsx";
import { useWeeklyEntryNodes } from "./entries.ts";
import { useEntryEditor } from "./use-entry-editor.ts";

export function WeekSidebar({ selectedDate, today }: { selectedDate: Date; today: Date }) {
  const { actions, draft, editing } = useEntryEditor("week");
  const weekKey = localDayKey(startOfWeek(selectedDate));
  const weekStart = useMemo(() => localDayFromKey(weekKey), [weekKey]);
  const currentWeekKey = localDayKey(startOfWeek(today));
  const previousWeekKeyRef = useRef(weekKey);
  const nodes = useWeeklyEntryNodes(weekKey, weekKey === currentWeekKey);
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

  return (
    <aside
      aria-label="Week entries"
      className="h-full w-72 shrink-0 overflow-y-auto border-l border-border bg-surface px-4 pt-4 pb-6"
    >
      <section aria-labelledby="this-week-heading">
        <header className="mb-1 flex items-center gap-2 py-2">
          <h2
            id="this-week-heading"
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
          typePickerPlacement="inline"
        />
      </section>
    </aside>
  );
}
