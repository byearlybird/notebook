import { CalendarCheckIcon, CaretRightIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useToday } from "@studio/app";
import { Button, Card, EmptyState } from "@studio/ui";
import {
  dateRange,
  formatDateRange,
  localDayFromKey,
  localDayKey,
  monthGrid,
  plural,
  startOfMonth,
} from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useMemo, useState } from "react";
import { TabPage } from "../app/tab-page";
import { HabitDetail, ProgressBar, WeekBars, TrendWord } from "./habit-detail";
import { HabitIcon } from "./habit-icon";
import { HabitMonth } from "./habit-month";
import { HabitDrawer } from "./habit-panel";
import type { HabitScreen } from "./habit-panel";
import { SETTLE_DAYS, habitProgress, isBuilt } from "./habit-progress";
import type { HabitProgress } from "./habit-progress";
import { compareHabits } from "./habit-queries";
import type { Habit, HabitID } from "./habit-schema";
import { useDayHabits, useHabits } from "./use-habits";

/** Weeks of bars on each card. */
const CARD_WEEKS = 10;

type ActiveProgress = { progress: HabitProgress; doneOn: Set<DayKey> };

/**
 * The habits being built: a month to read back, a card per active habit on its
 * way to SETTLE_DAYS, and the ones already built. Days are marked from the day
 * header on Home, not here.
 */
export function HabitsView() {
  const today = useToday();
  const todayKey = localDayKey(today);
  const habits = useHabits();
  const [month, setMonth] = useState(() => startOfMonth(today));
  const [manage, setManage] = useState<HabitScreen | undefined>();
  const [detailId, setDetailId] = useState<HabitID | undefined>();

  const weeks = useMemo(() => monthGrid(month), [month]);
  const monthDates = useMemo(() => weeks.flat(), [weeks]);
  const monthByDay = useDayHabits(monthDates);

  const active = useMemo(
    () => (habits ?? []).filter((habit) => !habit.archived).toSorted(compareHabits),
    [habits],
  );
  const progress = useActiveProgress(active, todayKey);
  // Newest built first. isBuilt means builtOn is set.
  const built = (habits ?? [])
    .filter(isBuilt)
    .toSorted((left, right) => (right.builtOn ?? "").localeCompare(left.builtOn ?? ""));

  const openManage = () => setManage({ kind: "list" });
  const detailHabit = active.find((habit) => habit.id === detailId);
  const detailProgress = detailHabit && progress?.get(detailHabit.id);

  return (
    <TabPage
      title="Habits"
      className="gap-6"
      actions={
        <Button
          intent="ghost"
          size="icon-sm"
          aria-label="Manage habits"
          aria-haspopup="dialog"
          onClick={openManage}
        >
          <SlidersHorizontalIcon aria-hidden="true" />
        </Button>
      }
    >
      {habits && active.length === 0 && built.length === 0 ? (
        <div className="my-auto flex flex-col items-center pb-12">
          <EmptyState
            icon={CalendarCheckIcon}
            title="No habits yet"
            detail={`Pick up to three to build. Most take about ${SETTLE_DAYS} days to stick.`}
          />
          <Button size="sm" aria-haspopup="dialog" onClick={openManage}>
            Add a habit
          </Button>
        </div>
      ) : (
        <>
          <HabitMonth
            month={month}
            weeks={weeks}
            byDay={monthByDay}
            today={today}
            onMonthChange={setMonth}
          />

          <section aria-labelledby="building-heading" className="flex flex-col gap-2">
            <h2 id="building-heading" className="text-label font-semibold text-text-muted">
              Building
            </h2>
            {active.length === 0 ? (
              <Card className="flex flex-col items-start gap-2 p-4">
                <p className="text-caption text-text-muted">Nothing in progress.</p>
                <Button size="sm" aria-haspopup="dialog" onClick={openManage}>
                  Add a habit
                </Button>
              </Card>
            ) : null}
            {active.map((habit) => {
              const shown = progress?.get(habit.id);
              if (!shown) return null;
              return (
                <HabitCard
                  key={habit.id}
                  habit={habit}
                  progress={shown.progress}
                  doneToday={shown.doneOn.has(todayKey)}
                  onOpen={() => setDetailId(habit.id)}
                />
              );
            })}
          </section>

          {built.length > 0 ? (
            <section aria-labelledby="built-heading" className="flex flex-col gap-2">
              <h2 id="built-heading" className="text-label font-semibold text-text-muted">
                Built
              </h2>
              <Card render={<ul />} className="divide-y divide-border">
                {built.map((habit) => (
                  <BuiltRow key={habit.id} habit={habit} today={today} />
                ))}
              </Card>
            </section>
          ) : null}
        </>
      )}

      <HabitDetail
        shown={
          detailHabit && detailProgress
            ? { habit: detailHabit, progress: detailProgress.progress }
            : undefined
        }
        onClose={() => setDetailId(undefined)}
        onEdit={(habit) => {
          setDetailId(undefined);
          setManage({ kind: "edit", id: habit.id });
        }}
      />
      <HabitDrawer screen={manage} onScreenChange={setManage} />
    </TabPage>
  );
}

/**
 * Each active habit's progress, read from every day since the earliest of them
 * became active; undefined until read.
 */
function useActiveProgress(
  active: Habit[],
  todayKey: DayKey,
): Map<HabitID, ActiveProgress> | undefined {
  let firstKey: DayKey | undefined;
  for (const habit of active) {
    // ISO calendar dates have the same lexical and chronological order.
    if (firstKey === undefined || habit.createdOn < firstKey) firstKey = habit.createdOn;
  }
  // Keyed by day keys, so a new Date for the same day reads nothing again.
  const dates = useMemo(() => {
    if (firstKey === undefined || firstKey > todayKey) return [];
    const first = localDayFromKey(firstKey);
    const last = localDayFromKey(todayKey);
    // Rounded, as a day across a daylight-saving change isn't 24 hours.
    const count = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1;
    return dateRange(first, count);
  }, [firstKey, todayKey]);
  const byDay = useDayHabits(dates);

  return useMemo(() => {
    if (!byDay) return undefined;
    const doneOn = new Map<HabitID, Set<DayKey>>();
    for (const [dayKey, dayHabits] of byDay) {
      for (const { habit, done } of dayHabits) {
        if (!done) continue;
        const days = doneOn.get(habit.id) ?? new Set<DayKey>();
        days.add(dayKey);
        doneOn.set(habit.id, days);
      }
    }
    const today = localDayFromKey(todayKey);
    const result = new Map<HabitID, ActiveProgress>();
    for (const habit of active) {
      const days = doneOn.get(habit.id) ?? new Set<DayKey>();
      result.set(habit.id, { progress: habitProgress(habit, days, today), doneOn: days });
    }
    return result;
  }, [byDay, active, todayKey]);
}

function HabitCard({
  habit,
  progress,
  doneToday,
  onOpen,
}: {
  habit: Habit;
  progress: HabitProgress;
  doneToday: boolean;
  onOpen: () => void;
}) {
  const { daysActive, weeks, trend } = progress;
  const thisWeek = weeks.at(-1);
  return (
    <Card
      render={<button type="button" aria-haspopup="dialog" onClick={onOpen} />}
      className="flex flex-col gap-3 p-4 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
    >
      <div className="flex items-center gap-2.5 [&>svg]:size-4 [&>svg]:shrink-0">
        <HabitIcon icon={habit.icon} done={doneToday} />
        <span className="min-w-0 flex-1 truncate text-label font-semibold">{habit.name}</span>
        {doneToday ? <span className="text-caption text-text-muted">Done today</span> : null}
        <CaretRightIcon aria-hidden="true" className="text-text-muted" />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-caption text-text-muted tabular-nums">
          {daysActive >= SETTLE_DAYS
            ? `Past the usual ${SETTLE_DAYS} days. Feel automatic?`
            : `Day ${daysActive} of about ${SETTLE_DAYS}`}
        </span>
        <ProgressBar share={daysActive / SETTLE_DAYS} />
      </div>
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5 text-caption">
          <span className="tabular-nums">
            {thisWeek ? `${thisWeek.doneDays} of ${thisWeek.dueDays}` : "–"}{" "}
            <span className="text-text-muted">this week</span>
          </span>
          <span>
            <TrendWord trend={trend} />
            {trend.kind === "early" ? null : (
              <span className="text-text-muted"> vs a month ago</span>
            )}
          </span>
        </div>
        <div className="w-28 shrink-0">
          <WeekBars weeks={weeks.slice(-CARD_WEEKS)} heightPx={28} />
        </div>
      </div>
    </Card>
  );
}

function BuiltRow({ habit, today }: { habit: Habit; today: Date }) {
  // isBuilt means builtOn is set; this narrows it for the types.
  if (habit.builtOn === undefined) return null;
  const start = localDayFromKey(habit.createdOn);
  const end = localDayFromKey(habit.builtOn);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  return (
    <li className="flex items-center gap-2.5 px-4 py-3 [&>svg]:size-4 [&>svg]:shrink-0">
      <HabitIcon icon={habit.icon} done />
      <span className="min-w-0 flex-1 truncate text-label">{habit.name}</span>
      <span className="text-caption text-text-muted tabular-nums">
        {formatDateRange(start, end, { now: today })} · {plural(days, "day")}
      </span>
    </li>
  );
}
