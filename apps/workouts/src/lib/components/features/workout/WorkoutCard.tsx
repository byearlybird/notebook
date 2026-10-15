import { Card } from "@studio/ui";
import { CaretRightIcon } from "@phosphor-icons/react";
import { formatSetProgress } from "$lib/utils/completion";
import { CompletionIcon } from "../../shared/CompletionIcon";

type Props = {
  /** The workout's name on the timeline, its date in a routine's history */
  title: string;
  setCount: number;
  completeSets: number;
  tonnage: number;
};

export function WorkoutCard({ title, setCount, completeSets, tonnage }: Props) {
  return (
    // Pressed via the link it sits in, which carries `group`
    <Card className="flex-row items-center gap-4 px-5 py-4 transition-colors duration-150 group-active:bg-surface-hover motion-reduce:transition-none">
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
    </Card>
  );
}
