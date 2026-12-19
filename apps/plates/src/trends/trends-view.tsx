import { useToday } from "@studio/app";
import { SpinnerIcon } from "@phosphor-icons/react";
import { Card, LineChart, SegmentedControl, SegmentedControlItem, Stat } from "@byearlybird/ui";
import { formatCalendarDate, plural } from "@studio/utils";
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { Meal } from "../meals/meal-schema";
import { FULLNESS, HEALTH } from "../meals/scales";
import { RANGES, summarizeMonths, summarizeRange } from "./trends";
import type { RangeDays } from "./trends";

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });

const formatAverage = (value: number | null) => (value === null ? "–" : value.toFixed(1));
const formatShare = (value: number | null) =>
  value === null ? "–" : `${Math.round(value * 100)}%`;

function ShareChange({
  current,
  previous,
  rangeDays,
}: {
  current: number | null;
  previous: number | null;
  rangeDays: RangeDays;
}) {
  if (current === null || previous === null) return `vs previous ${rangeDays} days`;
  const points = Math.round((current - previous) * 100);
  if (points === 0) return `No change vs previous ${rangeDays} days`;
  return (
    <>
      <span className={points > 0 ? "text-success" : "text-danger"}>
        {points > 0 ? "▲" : "▼"} {Math.abs(points)} pts
      </span>{" "}
      vs previous {rangeDays} days
    </>
  );
}

export function RangeControl({
  value,
  onValueChange,
}: {
  value: RangeDays;
  onValueChange: (rangeDays: RangeDays) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Range"
      intent="secondary"
      className="lg:w-sm"
      value={value}
      onValueChange={(next) => onValueChange(RANGES.find((days) => days === next) ?? 30)}
    >
      {RANGES.map((days) => (
        <SegmentedControlItem key={days} value={days} className="flex-1">
          {days} days
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

export function TrendsView({
  meals,
  rangeDays,
}: {
  meals: Meal[] | undefined;
  rangeDays: RangeDays;
}) {
  const today = useToday();
  const range = useMemo(
    () => summarizeRange(meals ?? [], rangeDays, today),
    [meals, rangeDays, today],
  );
  const months = useMemo(() => summarizeMonths(meals ?? []), [meals]);

  if (!meals) return <SpinnerIcon className="mx-auto mt-30 animate-spin" />;

  const { current, previous, days, start } = range;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="In range for fullness"
          value={formatShare(current.fullnessOnTarget)}
          detail={
            <ShareChange
              current={current.fullnessOnTarget}
              previous={previous.fullnessOnTarget}
              rangeDays={rangeDays}
            />
          }
        />
        <Stat
          label="In range for health"
          value={formatShare(current.healthOnTarget)}
          detail={
            <ShareChange
              current={current.healthOnTarget}
              previous={previous.healthOnTarget}
              rangeDays={rangeDays}
            />
          }
        />
        <Stat
          label="Avg fullness"
          value={formatAverage(current.fullnessAverage)}
          detail={plural(current.mealCount, "meal")}
        />
        <Stat
          label="Avg health"
          value={formatAverage(current.healthAverage)}
          detail={`${current.mealCount + current.snackCount} logged`}
        />
        <Stat
          label="Snacks a day"
          value={formatAverage(current.snacksPerDay)}
          detail={plural(current.snackCount, "snack")}
        />
        <Stat label="Days logged" value={current.dayCount} detail={`of ${rangeDays}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartSection title="Fullness after meals" detail="Daily average. Shaded band is in range.">
          <LineChart
            aria-label="Daily average fullness"
            values={days.map((day) => day.fullness)}
            min={FULLNESS.min}
            max={FULLNESS.max}
            ticks={[1, 4, 7, 10]}
            band={FULLNESS.target}
            startLabel={formatCalendarDate(start)}
            endLabel={formatCalendarDate(today)}
          />
        </ChartSection>

        <ChartSection
          title="Health rating"
          detail="Daily average of meals and snacks. Shaded band is in range."
        >
          <LineChart
            aria-label="Daily average health"
            values={days.map((day) => day.health)}
            min={HEALTH.min}
            max={HEALTH.max}
            ticks={[1, 2, 3, 4, 5]}
            band={HEALTH.target}
            startLabel={formatCalendarDate(start)}
            endLabel={formatCalendarDate(today)}
          />
        </ChartSection>
      </div>

      {months.length > 0 && (
        <ChartSection
          title="By month"
          detail="“Both” is meals in range for fullness and health together."
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-label tabular-nums">
              <thead>
                <tr className="border-b border-border text-caption text-text-muted">
                  <th className="py-1.5 text-left font-medium">Month</th>
                  <th className="px-2 py-1.5 text-right font-medium">Meals</th>
                  <th className="px-2 py-1.5 text-right font-medium">Snacks</th>
                  <th className="px-2 py-1.5 text-right font-medium">Fullness</th>
                  <th className="px-2 py-1.5 text-right font-medium">Health</th>
                  <th className="py-1.5 pl-2 text-right font-medium">Both</th>
                </tr>
              </thead>
              <tbody>
                {months.map((month) => (
                  <tr key={month.month.getTime()} className="border-b border-border">
                    <td className="py-2 text-left whitespace-nowrap">
                      {monthFormat.format(month.month)}
                    </td>
                    <td className="px-2 py-2 text-right">{month.mealCount}</td>
                    <td className="px-2 py-2 text-right">{month.snackCount}</td>
                    <td className="px-2 py-2 text-right">{formatAverage(month.fullnessAverage)}</td>
                    <td className="px-2 py-2 text-right">{month.healthAverage.toFixed(1)}</td>
                    <td className="py-2 pl-2 text-right whitespace-nowrap">
                      <span
                        aria-hidden="true"
                        className="mr-1.5 inline-block h-1.5 rounded-control bg-accent-fill align-middle"
                        style={{ width: `${Math.round(month.bothOnTarget * 50)}px` }}
                      />
                      {Math.round(month.bothOnTarget * 100)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartSection>
      )}

      <p className="text-caption text-text-muted">
        Fullness levels follow the Hunger-Satiety Scale from UC Berkeley's Be Well at Work program.
      </p>
    </>
  );
}

function ChartSection({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <Card render={<section />} className="gap-1 p-4">
      <h2 className="text-subhead">{title}</h2>
      <p className="mb-2 text-label text-text-muted">{detail}</p>
      {children}
    </Card>
  );
}
