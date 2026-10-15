import type { TrackExercise } from "./common";

type Routine = {
  readonly id: string;
  readonly name: string;
};

type RoutineExercise = TrackExercise & {
  readonly id: string;
  readonly routineId: string;
  readonly exerciseId: string;
  readonly name: string;
  readonly sets: number;
  readonly order: number;
};

export type { Routine, RoutineExercise };
