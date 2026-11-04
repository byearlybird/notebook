import { ChevronRightIcon, Rows3Icon, SparkleIcon } from "lucide-react";
import { useLiveQuery } from "@studio/app";
import { Button, EmptyState, ScrollArea, ScrollAreaViewport, Working } from "@studio/ui";
import { addDays, dateRange, localDayFromKey, localDayKey, startOfWeek } from "@studio/utils";
import { cva } from "class-variance-authority";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EntryDay, EntryNode } from "@studio/notebook-core/entries/entry-model";
import { readEarliestEntryDay } from "@studio/notebook-core/entries/entry-queries";
import { useHomeEntries } from "../entries/use-home-entries";
import { useNotebookSpace } from "../entries/use-notebook";
import { HabitIcon } from "../habits/habit-icon";
import { habitWeeks, laneCount } from "@studio/notebook-core/habits/habit-lanes";
import type { HabitLane } from "@studio/notebook-core/habits/habit-lanes";
import { useDayHabits } from "../habits/use-habits";
import { useWeekRecaps } from "../recaps/recap-queries";
import type { Recap } from "@studio/notebook-core/recaps/recap-schema";
import { RecapFailure } from "../recaps/recap-slot";
import { canRecap, formatWeek } from "../recaps/recap-week";
import { useRecapRequest } from "../recaps/recapping";

const WEEKS_PER_PAGE = 8;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Whole weeks from one Monday back to a later one; rounding absorbs a daylight-saving hour. */
function weeksBetween(earlierMonday: Date, laterMonday: Date): number {
  return Math.round((laterMonday.getTime() - earlierMonday.getTime()) / WEEK_MS);
}

const weekCardVariants = cva(
  "scroll-mt-3 rounded-content border bg-surface px-5 py-4 transition-colors",
  {
    variants: {
      selected: {
        true: "border-accent",
        false: "border-border",
      },
    },
    defaultVariants: {
      selected: false,
    },
  },
);

const weekGapRuleVariants = cva("h-8 border-l-2 border-dotted", {
  variants: {
    selected: {
      true: "border-accent",
      false: "border-border-strong",
    },
  },
  defaultVariants: {
    selected: false,
  },
});

type TaskCounts = { done: number; open: number };

/** Tasks done and still open across a week's trees, nested ones included. */
function countTasks(days: readonly EntryDay[]): TaskCounts {
  const counts = { done: 0, open: 0 };
  const visit = (entry: EntryNode) => {
    if (entry.kind === "task" && entry.status === "complete") counts.done += 1;
    if (entry.kind === "task" && entry.status === "incomplete") counts.open += 1;
    for (const child of entry.children) visit(child);
  };
  for (const day of days) for (const entry of day.entries) visit(entry);
  return counts;
}

/**
 * Home folded to one card per week written in, newest first: the week's
 * recap, its task counts and its habits, to skim without scrolling past every
 * day. Opening a week returns to the days at its Monday.
 *
 * The selected date's week is outlined, or, with nothing written in it, the
 * gap it falls in is. Each new `scrollRequest` scrolls there, reading further
 * back first when the week is older than the cards so far. A week with neither
 * a card nor a gap of its own lands on the next older card, or nowhere when
 * none has been read.
 */
export function WeeksView({
  today,
  selectedDate,
  scrollRequest,
  onOpenWeek,
}: {
  today: Date;
  selectedDate: Date;
  scrollRequest: number;
  onOpenWeek: (weekStart: Date) => void;
}) {
  const [weekCount, setWeekCount] = useState(WEEKS_PER_PAGE);
  const [scrolledRequest, setScrolledRequest] = useState(scrollRequest);
  const viewportRef = useRef<HTMLDivElement>(null);
  const thisWeek = startOfWeek(today);
  const thisWeekKey = localDayKey(thisWeek);
  const selectedWeek = startOfWeek(selectedDate);
  const selectedBack = weeksBetween(selectedWeek, thisWeek);
  const scrollPending = scrollRequest !== scrolledRequest;
  if (scrollPending && selectedBack >= weekCount) {
    setWeekCount(Math.ceil((selectedBack + 1) / WEEKS_PER_PAGE) * WEEKS_PER_PAGE);
  }

  // Keyed by the week's day key, so a new Date for the same day reads nothing again.
  const { weekStarts, dates } = useMemo(() => {
    const newestWeek = localDayFromKey(thisWeekKey);
    const oldest = addDays(newestWeek, -7 * (weekCount - 1));
    return {
      weekStarts: Array.from({ length: weekCount }, (_, back) => addDays(newestWeek, -7 * back)),
      dates: dateRange(oldest, 7 * weekCount),
    };
  }, [thisWeekKey, weekCount]);
  const { days } = useHomeEntries(dates);
  // Null once read means nothing is written; undefined means it isn't read yet.
  const earliestDay = useLiveQuery(useNotebookSpace(), readEarliestEntryDay, []);
  const firstRead = dates[0];
  const hasEarlier =
    earliestDay != null && firstRead !== undefined && earliestDay < localDayKey(firstRead);
  const byDay = useDayHabits(dates);
  const recapsByWeek = useWeekRecaps(dates);
  const lanesByWeek = useMemo(
    () => byDay && habitWeeks(byDay, weekStarts, today),
    [byDay, weekStarts, today],
  );

  // Only weeks with entries get a card, each knowing how many weeks back it is.
  const writtenWeeks = weekStarts
    .map((weekStart, back) => {
      // dates runs oldest first, so the week `back` weeks ago starts this far in.
      const offset = 7 * (weekCount - 1 - back);
      return { weekStart, back, days: days.slice(offset, offset + 7) };
    })
    .filter((week) => week.days.some((day) => day.entries.length > 0));

  // The selected week's card, or the older card past the gap it falls in.
  const landingBack = writtenWeeks.find((week) => week.back >= selectedBack)?.back;

  // Scrolls once the landing has been read and drawn, before paint, so the
  // list never shows from the top first.
  useLayoutEffect(() => {
    if (!scrollPending) return;
    const target = viewportRef.current?.querySelector("[data-scroll-target]");
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    setScrolledRequest(scrollRequest);
  }, [scrollPending, scrollRequest, landingBack]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg max-lg:order-last lg:h-full">
      {/* The same band as the days', so the first card lands level with the sidebar. */}
      <div className="h-4 shrink-0 max-lg:hidden" aria-hidden="true" />
      <ScrollArea className="flex-1">
        <ScrollAreaViewport
          ref={viewportRef}
          className="overscroll-contain max-lg:pb-(--tab-bar-clearance)"
        >
          <div className="flex w-full flex-col gap-3 px-4 pt-2 pb-10 lg:px-6">
            {writtenWeeks.map((week, index) => {
              // A run of empty weeks between two cards is one gap; those before
              // the newest card or after the oldest aren't between anything.
              const newer = writtenWeeks[index - 1];
              const skipped = newer ? week.back - newer.back - 1 : 0;
              const gapHoldsSelected =
                newer !== undefined && selectedBack > newer.back && selectedBack < week.back;
              const landsHere = scrollPending && week.back === landingBack;
              return (
                <Fragment key={week.weekStart.getTime()}>
                  {skipped > 0 ? (
                    <WeekGap
                      weeks={skipped}
                      nothingWrittenIn={gapHoldsSelected ? selectedWeek : undefined}
                      today={today}
                      scrollTarget={scrollPending && gapHoldsSelected}
                    />
                  ) : null}
                  <WeekCard
                    selected={week.back === selectedBack}
                    scrollTarget={landsHere && !gapHoldsSelected}
                    weekStart={week.weekStart}
                    days={week.days}
                    recap={recapsByWeek.get(localDayKey(week.weekStart))}
                    lanes={lanesByWeek?.[week.back]?.lanes ?? []}
                    today={today}
                    onOpen={() => onOpenWeek(week.weekStart)}
                  />
                </Fragment>
              );
            })}
            {hasEarlier ? (
              <Button
                intent="ghost"
                size="sm"
                className="self-center"
                onClick={() => {
                  // Reading further back for itself, not for a pick still waiting to land.
                  setScrolledRequest(scrollRequest);
                  setWeekCount((count) => count + WEEKS_PER_PAGE);
                }}
              >
                Earlier weeks
              </Button>
            ) : null}
            {earliestDay === null ? (
              <EmptyState
                icon={Rows3Icon}
                title="No weeks yet"
                detail="Each week you write in gets a card here."
              />
            ) : null}
          </div>
        </ScrollAreaViewport>
      </ScrollArea>
    </div>
  );
}

function WeekCard({
  selected,
  scrollTarget,
  weekStart,
  days,
  recap,
  lanes,
  today,
  onOpen,
}: {
  selected: boolean;
  scrollTarget: boolean;
  weekStart: Date;
  days: EntryDay[];
  recap: Recap | undefined;
  lanes: HabitLane[];
  today: Date;
  onOpen: () => void;
}) {
  const week = formatWeek(weekStart, today);
  const tasks = countTasks(days);
  return (
    <article
      aria-label={`Week of ${week}`}
      aria-current={selected ? "date" : undefined}
      data-scroll-target={scrollTarget ? "" : undefined}
      className={weekCardVariants({ selected })}
    >
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex flex-1 items-center gap-1.5 text-subhead font-semibold">
          {recap ? (
            <SparkleIcon aria-hidden="true" fill="currentColor" className="size-3.5 text-accent" />
          ) : null}
          {week}
        </h2>
        <p className="flex gap-3 text-caption text-text-muted tabular-nums">
          <span>{tasks.done} done</span>
          {tasks.open > 0 ? <span>{tasks.open} open</span> : null}
        </p>
      </header>
      <div className="mt-2">
        {recap ? (
          <p className="whitespace-pre-line">{recap.summary}</p>
        ) : (
          <RecapRequest weekStart={weekStart} days={days} lanes={lanes} today={today} />
        )}
      </div>
      <footer className="mt-3 flex items-center gap-4">
        <ul className="flex flex-1 flex-wrap gap-x-4 gap-y-1">
          {lanes.map((lane) => (
            <li
              key={lane.habit.id}
              className="flex items-center gap-1.5 text-caption text-text-muted tabular-nums [&>svg]:size-3.5"
            >
              <HabitIcon icon={lane.habit.icon} />
              <span className="sr-only">{lane.habit.name}</span>
              {laneCount(lane)}
            </li>
          ))}
        </ul>
        <Button intent="ghost" size="sm" className="-my-1 -mr-2" onClick={onOpen}>
          Open
          <ChevronRightIcon aria-hidden="true" />
        </Button>
      </footer>
    </article>
  );
}

/**
 * A dotted rule standing in for weeks with nothing written between two cards,
 * naming the selected week when it is one of them.
 */
function WeekGap({
  weeks,
  nothingWrittenIn,
  today,
  scrollTarget,
}: {
  weeks: number;
  nothingWrittenIn: Date | undefined;
  today: Date;
  scrollTarget: boolean;
}) {
  return (
    <div
      data-scroll-target={scrollTarget ? "" : undefined}
      className="flex scroll-mt-3 flex-col items-center gap-1"
    >
      <div
        role="separator"
        aria-label={`${weeks} ${weeks === 1 ? "week" : "weeks"} with nothing written`}
        className={weekGapRuleVariants({ selected: nothingWrittenIn !== undefined })}
      />
      {nothingWrittenIn ? (
        <p className="text-caption text-accent">
          Nothing written {formatWeek(nothingWrittenIn, today)}
        </p>
      ) : null}
    </div>
  );
}

/** Where a week without a recap offers one, as its slot between the days does. */
function RecapRequest({
  weekStart,
  days,
  lanes,
  today,
}: {
  weekStart: Date;
  days: EntryDay[];
  lanes: HabitLane[];
  today: Date;
}) {
  const { recapping, request } = useRecapRequest(weekStart, days, lanes);

  if (recapping?.kind === "working") {
    return <Working className="text-label">Recapping…</Working>;
  }
  if (!canRecap(weekStart, today, days, lanes)) {
    return <p className="text-label text-text-muted">The recap is ready once Sunday comes.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {recapping?.kind === "failed" ? <RecapFailure message={recapping.message} /> : null}
      <Button intent="ghost" size="sm" className="-ml-2" onClick={request}>
        <SparkleIcon aria-hidden="true" />
        {recapping?.kind === "failed" ? "Try again" : "Recap this week"}
      </Button>
    </div>
  );
}
