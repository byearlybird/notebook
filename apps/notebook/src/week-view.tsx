import { PlusIcon } from "@phosphor-icons/react";
import { Button, ScrollArea, ScrollAreaViewport } from "@studio/ui";
import { formatCalendarDate, localDayKey } from "@studio/utils";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { Ref } from "react";
import { DayHeader } from "./day-header.tsx";
import { EntryArea } from "./entry-area.tsx";
import type { EntryAreaActions } from "./entry-area.tsx";
import type { Draft, EntryDay } from "./entries/entry-model.ts";
import type { Entry } from "./entries/entry-schema.ts";
import { HabitIcon } from "./habits/habit-icon.tsx";
import type { DayHabit } from "./habits/habit-queries.ts";
import type { HabitID } from "./habits/habit-schema.ts";

/** A child draft is displayed wherever its current parent is displayed. */
function dayKeyForDraft(days: EntryDay[], draft: Draft | null): string | null {
  if (!draft) return null;
  if (draft.parentId) {
    for (const day of days) {
      const pending = [...day.entries];
      for (let node = pending.pop(); node; node = pending.pop()) {
        if (node.id === draft.parentId) return day.key;
        pending.push(...node.children);
      }
    }
  }
  return localDayKey(draft.date);
}

/** How close to an edge the reader gets before the next weeks are added. */
const EXTEND_THRESHOLD_PX = 600;

export function WeekView({
  days,
  habitsByDay,
  editing,
  draft,
  actions,
  onToggleHabit,
  scrollRequest,
  scrollTarget,
  onVisibleDateChange,
  onExtendPast,
  onExtendFuture,
}: {
  days: EntryDay[];
  habitsByDay: Map<string, DayHabit[]>;
  editing: Entry | null;
  draft: Draft | null;
  actions: EntryAreaActions;
  onToggleHabit: (id: HabitID, dayKey: string) => void;
  scrollRequest: number;
  scrollTarget: Date;
  onVisibleDateChange: (date: Date) => void;
  onExtendPast: () => void;
  onExtendFuture: () => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLElement>(null);
  const scrollFrameRef = useRef<number | null>(null);
  // The scroll height measured just before earlier days were requested, and a
  // latch so one request is not repeated on every frame until it lands.
  const heightBeforePrependRef = useRef<number | null>(null);
  const appendRequestedRef = useRef(false);
  const targetKey = localDayKey(scrollTarget);
  const firstKey = days.at(0)?.key;
  const lastKey = days.at(-1)?.key;
  const dayByKey = new Map(days.map((day) => [day.key, day.date]));
  // A child draft follows its parent even if that root is dragged to another
  // day while the draft is open. Its own date remains the fallback for a root
  // draft or an orphan whose parent disappeared.
  const draftDayKey = dayKeyForDraft(days, draft);

  // Position a calendar target before paint so navigation never flashes the
  // start of its three-week window first.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const target = targetRef.current;
    // A jump replaces the window, so any prepend measured against the old one
    // is stale. Clearing it here relies on this effect running first.
    heightBeforePrependRef.current = null;
    if (!scroller || !target) return;

    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, [scrollRequest, targetKey]);

  // Earlier days push everything below them down by exactly the height they
  // add, so restoring that much scroll leaves the reader where they were.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const heightBeforePrepend = heightBeforePrependRef.current;
    heightBeforePrependRef.current = null;
    if (!scroller || heightBeforePrepend === null) return;

    scroller.scrollTop += scroller.scrollHeight - heightBeforePrepend;
  }, [firstKey]);

  useLayoutEffect(() => {
    appendRequestedRef.current = false;
  }, [lastKey]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
    },
    [],
  );

  const followScroll = () => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      const scroller = scrollerRef.current;
      if (!scroller) return;

      const scrollerTop = scroller.getBoundingClientRect().top;
      let closest: HTMLElement | null = null;
      let closestDistance = Number.POSITIVE_INFINITY;
      for (const section of scroller.querySelectorAll<HTMLElement>("[data-day-pane]")) {
        const distance = Math.abs(section.getBoundingClientRect().top - scrollerTop);
        if (distance < closestDistance) {
          closest = section;
          closestDistance = distance;
        }
      }

      const visibleDate = dayByKey.get(closest?.dataset.dayKey ?? "");
      if (visibleDate) onVisibleDateChange(visibleDate);
      extendNearEdges(scroller);
    });
  };

  // Measured on the way out, before the new days render, because the height
  // they add is only knowable as a difference against this.
  const extendNearEdges = (scroller: HTMLDivElement) => {
    if (scroller.scrollTop < EXTEND_THRESHOLD_PX) {
      if (heightBeforePrependRef.current !== null) return;
      heightBeforePrependRef.current = scroller.scrollHeight;
      onExtendPast();
      return;
    }

    const distanceToEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (distanceToEnd >= EXTEND_THRESHOLD_PX || appendRequestedRef.current) return;
    appendRequestedRef.current = true;
    onExtendFuture();
  };

  return (
    // On a narrow screen the week tray sits above the days, though it follows them in the DOM.
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg max-lg:order-last lg:h-full">
      {/* The scroller starts below this band rather than at the window top, so
          a stuck day header lands on the same line as the sidebar headings.
          Padding on the scroller could not do it: padding-top is inside the
          scrollport, which is what a sticky header pins to. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport
          ref={scrollerRef}
          className="snap-y snap-proximity overscroll-contain [overflow-anchor:none]"
          onScroll={followScroll}
        >
          {days.map((day) => (
            <DayPane
              key={day.key}
              sectionRef={day.key === targetKey ? targetRef : undefined}
              day={day}
              habits={habitsByDay.get(day.key) ?? []}
              editing={editing}
              draft={day.key === draftDayKey ? draft : null}
              actions={actions}
              onToggleHabit={onToggleHabit}
            />
          ))}
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}

function DayPane({
  sectionRef,
  day,
  habits,
  editing,
  draft,
  actions,
  onToggleHabit,
}: {
  sectionRef?: Ref<HTMLElement>;
  day: EntryDay;
  habits: DayHabit[];
  editing: Entry | null;
  draft: Draft | null;
  actions: EntryAreaActions;
  onToggleHabit: (id: HabitID, dayKey: string) => void;
}) {
  return (
    <section
      ref={sectionRef}
      data-day-key={day.key}
      data-day-pane
      // Spacing sits below the entries, never above the header: a pane snaps to
      // its top edge, so anything above the header pushes it off the line the
      // header is stuck on.
      className="mx-auto min-h-64 w-full max-w-3xl snap-start px-3 pb-10 last:min-h-full max-sm:pointer-coarse:px-5 sm:px-6"
    >
      <DayHeader
        date={day.date}
        action={
          <span className="flex items-center gap-0.5">
            {habits.map(({ habit, done }) => (
              <Button
                key={habit.id}
                intent="ghost"
                size="icon-sm"
                aria-label={habit.name}
                aria-pressed={done}
                onClick={() => onToggleHabit(habit.id, day.key)}
              >
                <HabitIcon icon={habit.icon} filled={done} />
              </Button>
            ))}
            <Button
              intent="ghost"
              size="icon-sm"
              aria-label={`Add entry on ${formatCalendarDate(day.date, { month: "long" })}`}
              onClick={() => actions.startDraft(day.date)}
            >
              <PlusIcon />
            </Button>
          </span>
        }
      />
      <EntryArea
        date={day.date}
        dayKey={day.key}
        nodes={day.entries}
        editing={editing}
        draft={draft}
        actions={actions}
        period="day"
      />
    </section>
  );
}
