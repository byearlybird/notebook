import type { ReactNode } from "react";

export interface StatProps {
  /** What the number is, such as "Avg fullness" */
  label: ReactNode;
  value: ReactNode;
  /** A line under the value, such as a count or the change since last time */
  detail?: ReactNode;
}

/** One figure in a summary: a small label, a large number and a line of context, in a flat card. */
export function Stat({ label, value, detail }: StatProps) {
  return (
    <div className="flex flex-col gap-0.5 rounded-content border border-border bg-surface px-4 py-3">
      <span className="text-caption text-text-muted">{label}</span>
      <span className="text-title font-bold tabular-nums">{value}</span>
      {detail !== undefined && (
        <span className="text-caption text-text-muted tabular-nums">{detail}</span>
      )}
    </div>
  );
}
