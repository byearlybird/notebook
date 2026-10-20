import { useWorkoutsSpace } from "../db.ts";
import { readWorkoutsInfo } from "../workouts/workout-queries.ts";
import { useLiveQuery } from "@studio/app";
import { EmptyState } from "@studio/ui";
import { formatFullDate } from "@studio/utils";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import { Sheet } from "../page/sheet.tsx";
import { WorkoutRow } from "../workouts/workout-row.tsx";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routineId: string;
};

/** The workouts started from a routine, newest first; each opens the workout. */
export function RoutineHistorySheet({ open, onOpenChange, routineId }: Props) {
  const workouts = useLiveQuery(useWorkoutsSpace(), (tx) => readWorkoutsInfo(tx, routineId), [
    routineId,
  ]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="History">
      {workouts?.length === 0 && (
        <EmptyState
          icon={ClockCounterClockwiseIcon}
          title="No history yet."
          detail="Workouts of this routine will appear here."
        />
      )}
      <ul className="flex flex-col">
        {workouts?.map((workout) => (
          <li key={workout.id}>
            <WorkoutRow
              workoutId={workout.id}
              title={formatFullDate(new Date(workout.startTime))}
              setCount={workout.setCount}
              completeSets={workout.completeSets}
              tonnage={workout.tonnage}
              exercises={workout.exercises}
              ground="surface"
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
