import { Card } from "@studio/ui";
import { CaretRightIcon } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { formatSetProgress } from "$lib/utils/completion";
import { CompletionIcon } from "../../shared/completion-icon";

type Props = {
  /** The workout's name on the timeline, its date in a routine's history sheet */
  title: string;
  setCount: number;
  completeSets: number;
  tonnage: number;
  /** The link to the workout, which the card becomes */
  render: ReactElement;
};

export function WorkoutCard({ title, setCount, completeSets, tonnage, render }: Props) {
  return (
    <Card interaction="pressable" render={render}>
      <span className="flex items-center gap-4 px-5 py-4">
        <span className="shrink-0">
          <CompletionIcon done={completeSets} total={setCount} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-display text-subhead capitalize">{title}</span>
          <span className="text-text-muted tabular-nums">
            {formatSetProgress(completeSets, setCount)} · {Math.round(tonnage).toLocaleString()} lbs
          </span>
        </span>
        <CaretRightIcon size={16} className="shrink-0 text-text-muted" />
      </span>
    </Card>
  );
}
