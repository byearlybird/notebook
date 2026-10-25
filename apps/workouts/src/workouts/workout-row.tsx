import { ListRow } from "@studio/ui";
import type { ListRowProps } from "@studio/ui";
import { Link } from "@tanstack/react-router";
import { formatSetProgress } from "./completion";
import { CompletionIcon } from "./completion-icon";
import type { WorkoutID } from "./workout-schema";

type Props = {
  workoutId: WorkoutID;
  /** The workout's name on the timeline, its date in a routine's history sheet */
  title: string;
  setCount: number;
  completeSets: number;
  tonnage: number;
  exercises: string[];
  /** `surface` in the history sheet */
  ground?: ListRowProps["ground"];
};

/** A workout's completion icon beside its title, its progress and its exercises, as routines list theirs */
export function WorkoutRow({
  workoutId,
  title,
  setCount,
  completeSets,
  tonnage,
  exercises,
  ground,
}: Props) {
  return (
    <ListRow
      render={<Link to="/workouts/$workoutId" params={{ workoutId }} />}
      ground={ground}
      leading={<CompletionIcon done={completeSets} total={setCount} />}
      title={title}
      meta={
        <span className="tabular-nums">
          {formatSetProgress(completeSets, setCount)} · {Math.round(tonnage).toLocaleString()} lbs
        </span>
      }
      detail={exercises.length > 0 ? exercises.join(", ") : undefined}
    />
  );
}
