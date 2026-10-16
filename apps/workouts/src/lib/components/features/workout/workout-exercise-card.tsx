import { Card } from "@studio/ui";
import { CaretDownIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { formatSetProgress } from "$lib/utils/completion";
import { CompletionIcon } from "../../shared/completion-icon";

type Props = {
  exerciseName: string;
  setCount: number;
  completeSets: number;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  /** Icon buttons beside the header, e.g. an options menu */
  actions?: ReactNode;
  /** The set rows, shown while expanded */
  children: ReactNode;
};

/** One exercise of a workout, its sets logged in place. The header folds it away. */
export function WorkoutExerciseCard({
  exerciseName,
  setCount,
  completeSets,
  collapsed,
  onCollapsedChange,
  actions,
  children,
}: Props) {
  return (
    <Card>
      <div className="flex items-center gap-1 pr-3">
        <button
          type="button"
          aria-expanded={!collapsed}
          className="group flex min-w-0 flex-1 cursor-pointer items-center gap-4 py-4 pl-5 text-left transition-opacity active:opacity-60"
          onClick={() => onCollapsedChange(!collapsed)}
        >
          <span className="shrink-0">
            <CompletionIcon done={completeSets} total={setCount} />
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-subhead">{exerciseName}</span>
            <span className="text-text-muted">{formatSetProgress(completeSets, setCount)}</span>
          </span>
          <CaretDownIcon
            size={16}
            className="shrink-0 -rotate-90 text-text-muted transition-transform group-aria-expanded:rotate-0 motion-reduce:transition-none"
          />
        </button>
        {actions}
      </div>
      {!collapsed && <div className="flex flex-col gap-3 px-5 pb-5">{children}</div>}
    </Card>
  );
}
