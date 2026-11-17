import { PencilSimpleIcon, SealCheckIcon } from "@phosphor-icons/react";
import { save, useToday } from "@studio/app";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  DrawerCloseButton,
  DrawerFooter,
  Sheet,
  Stat,
  useIsDesktop,
} from "@studio/ui";
import { absurd, formatCalendarDate, localDayFromKey, plural } from "@studio/utils";
import { cx } from "class-variance-authority";
import { useState } from "react";
import { useHabitActions } from "../entries/use-notebook";
import { SETTLE_DAYS } from "./habit-progress";
import type { HabitProgress, HabitTrend, HabitWeekCount } from "./habit-progress";
import type { Habit } from "./habit-schema";

const WEEKDAY_NAMES = [
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
];
const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/** Below this share of days done, a bar is dimmed. */
const LOW_SHARE = 0.5;

function trendLabel(trend: HabitTrend): string {
  switch (trend.kind) {
    case "early":
      return "Too early to tell";
    case "up":
      return "Picking up";
    case "steady":
      return "Holding steady";
    case "down":
      return "Slipping";
    default:
      return absurd(trend);
  }
}

/** The trend in a word, green when picking up and red when slipping. */
export function TrendWord({ trend }: { trend: HabitTrend }) {
  const tone =
    trend.kind === "up" ? "text-success" : trend.kind === "down" ? "text-danger" : "text-text";
  return <span className={tone}>{trendLabel(trend)}</span>;
}

/** One bar per week, its height the share of active days done; the week still going is fainter. */
export function WeekBars({ weeks, heightPx }: { weeks: HabitWeekCount[]; heightPx: number }) {
  return (
    <div aria-hidden="true" className="flex items-end gap-0.5" style={{ height: heightPx }}>
      {weeks.map((week) => {
        const share = week.doneDays / week.dueDays;
        return (
          <span
            key={week.start.getTime()}
            className={cx(
              "flex-1 rounded-t-[3px] rounded-b-[1px] bg-accent-fill",
              share < LOW_SHARE && "opacity-45",
              week.dueDays < 7 && "opacity-35",
            )}
            style={{ height: Math.max(3, share * heightPx) }}
          />
        );
      })}
    </div>
  );
}

export function ProgressBar({ share, className }: { share: number; className?: string }) {
  return (
    <div className={cx("h-1 overflow-hidden rounded-full bg-surface-hover", className)}>
      <div
        className="h-full rounded-full bg-accent-fill"
        style={{ width: `${Math.min(1, share) * 100}%` }}
      />
    </div>
  );
}

/**
 * One active habit in depth: how far into SETTLE_DAYS it is, how it's going,
 * and the way to call it built once it runs itself.
 */
export function HabitDetail({
  shown,
  onClose,
  onEdit,
}: {
  /** The habit open, with its progress; undefined while closed. */
  shown: { habit: Habit; progress: HabitProgress } | undefined;
  onClose: () => void;
  onEdit: (habit: Habit) => void;
}) {
  const isDesktop = useIsDesktop();
  // The last habit shown stays while the sheet slides closed, so it doesn't
  // empty and shrink on the way out, as after "It's a habit now", which takes
  // the habit out of those active before the sheet closes.
  const [lastShown, setLastShown] = useState(shown);
  if (shown && (shown.habit !== lastShown?.habit || shown.progress !== lastShown.progress)) {
    setLastShown(shown);
  }
  const content = shown ?? lastShown;
  return (
    <Sheet
      open={shown !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={content?.habit.name ?? ""}
    >
      {isDesktop ? <DrawerCloseButton /> : null}
      {content ? (
        <DetailBody
          habit={content.habit}
          progress={content.progress}
          onClose={onClose}
          onEdit={onEdit}
        />
      ) : null}
    </Sheet>
  );
}

function DetailBody({
  habit,
  progress,
  onClose,
  onEdit,
}: {
  habit: Habit;
  progress: HabitProgress;
  onClose: () => void;
  onEdit: (habit: Habit) => void;
}) {
  const today = useToday();
  const { markHabitBuilt } = useHabitActions();
  const [confirmingBuilt, setConfirmingBuilt] = useState(false);
  const { daysActive, weeks, trend, recentDaysPerWeek, weekdayShares } = progress;
  const settled = daysActive >= SETTLE_DAYS;
  const recentWeeks = weeks.slice(-26);
  const hardestDay = hardestWeekday(weekdayShares, weeks);

  return (
    <div className="flex grow flex-col gap-6">
      <section className="flex flex-col gap-2 rounded-content border border-border bg-surface px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-label font-semibold">{settled ? "Settling in" : "Building"}</h3>
          <span className="text-caption text-text-muted tabular-nums">
            Since {formatCalendarDate(localDayFromKey(habit.createdOn), { now: today })} · day{" "}
            {daysActive}
          </span>
        </div>
        <ProgressBar share={daysActive / SETTLE_DAYS} className="h-1.5" />
        <p className="text-caption text-text-muted">
          {settled
            ? `Most people find a daily habit feels automatic after about ${SETTLE_DAYS} days, though it ranges from a few weeks to many months. If this one runs itself now, make room for the next.`
            : `Most people need about ${SETTLE_DAYS} days for a habit to feel automatic. Missing a day here and there doesn't reset that. ${plural(SETTLE_DAYS - daysActive, "day")} to go.`}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Days a week, lately"
          value={recentDaysPerWeek === undefined ? "–" : recentDaysPerWeek.toFixed(1)}
          detail="Last 4 full weeks"
        />
        <Stat
          label="Trend"
          value={
            <span className="text-subhead">
              <TrendWord trend={trend} />
            </span>
          }
          detail="Last 4 weeks vs 4 before"
        />
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-label font-semibold">Week by week</h3>
        <WeekBars weeks={recentWeeks} heightPx={72} />
        <div className="flex justify-between text-micro text-text-muted">
          <span>
            {weeks.length > recentWeeks.length ? `${recentWeeks.length} weeks ago` : "First week"}
          </span>
          <span>This week</span>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-label font-semibold">By weekday</h3>
        <div aria-hidden="true" className="flex h-18 items-end gap-1.5">
          {weekdayShares.map((share, index) => (
            <div key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span
                className={cx(
                  "w-full rounded-t-[3px] rounded-b-[1px] bg-accent-fill",
                  share !== undefined && share < LOW_SHARE && "opacity-45",
                )}
                style={{ height: share === undefined ? 0 : Math.max(3, share * 52) }}
              />
              <span className="text-micro text-text-muted">{WEEKDAY_LETTERS[index]}</span>
            </div>
          ))}
        </div>
        {hardestDay ? (
          <p className="text-caption text-text-muted">{hardestDay} are your hardest day.</p>
        ) : null}
      </section>

      <DrawerFooter>
        <div className="flex gap-3">
          <Button intent="secondary" onClick={() => onEdit(habit)}>
            <PencilSimpleIcon aria-hidden="true" />
            Edit
          </Button>
          <Button
            className="flex-1"
            intent={settled ? "primary" : "secondary"}
            onClick={() => setConfirmingBuilt(true)}
          >
            <SealCheckIcon aria-hidden="true" />
            It's a habit now
          </Button>
        </div>
      </DrawerFooter>

      {/* Asked first: undoing it is a restore, which starts the count again. */}
      <Dialog open={confirmingBuilt} onOpenChange={setConfirmingBuilt}>
        <DialogPopup>
          <DialogTitle>Call {habit.name} a habit?</DialogTitle>
          <DialogDescription>
            It moves to Built with its {plural(daysActive, "day")}, and makes room for the next. If
            you restore it later, it starts again from day 1.
          </DialogDescription>
          <DialogActions>
            <DialogCancel />
            <Button onClick={() => save(markHabitBuilt(habit.id).then(onClose))}>
              It's a habit now
            </Button>
          </DialogActions>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

/**
 * The weekday done least, once every weekday has come round twice and one
 * stands out; otherwise undefined, as a week or two says nothing yet.
 */
function hardestWeekday(
  shares: (number | undefined)[],
  weeks: HabitWeekCount[],
): string | undefined {
  if (weeks.filter((week) => week.dueDays === 7).length < 2) return undefined;
  let hardest: { index: number; share: number } | undefined;
  let best = 0;
  shares.forEach((share, index) => {
    if (share === undefined) return;
    best = Math.max(best, share);
    if (!hardest || share < hardest.share) hardest = { index, share };
  });
  if (!hardest || best - hardest.share < 0.2) return undefined;
  return WEEKDAY_NAMES[hardest.index];
}
