import type { RoutineInfo } from "./routine-queries";
import type { RoutineID } from "./routine-schema";
import { Button, EmptyState, Sheet } from "@studio/ui";
import { ArrowRightIcon, StackIcon } from "@phosphor-icons/react";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** undefined while loading */
  routines?: RoutineInfo[];
  onStart: (routineId: RoutineID) => void;
  /** With nothing to start, where to go to make a routine */
  onOpenLibrary: () => void;
};

/** Picks a routine from the library to start a workout from. */
export function StartWorkoutSheet({ open, onOpenChange, routines, onStart, onOpenLibrary }: Props) {
  const isEmpty = routines?.length === 0;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Start a workout"
      description={isEmpty ? undefined : "Its planned sets come along, ready to log."}
      footer={
        isEmpty && (
          <Button className="flex-1" onClick={onOpenLibrary}>
            Go to Routines
            <ArrowRightIcon />
          </Button>
        )
      }
    >
      {isEmpty && (
        <EmptyState
          icon={StackIcon}
          title="No routines yet."
          detail="Make a routine first, then start workouts from it."
        />
      )}
      <ul className="divide-y divide-border">
        {routines?.map((routine) => (
          <li key={routine.id}>
            <button
              type="button"
              className="flex w-full cursor-pointer flex-col gap-1 py-3 text-left transition-opacity active:opacity-60"
              onClick={() => onStart(routine.id)}
            >
              <span className="font-display text-subhead">{routine.name}</span>
              <span className="truncate text-text-muted">
                {routine.exercises.length > 0 ? routine.exercises.join(", ") : "No exercises yet"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
