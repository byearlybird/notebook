import type { TrackExercise } from "../set-units.ts";

type Routine = {
  readonly id: string;
  readonly name: string;
  /** ISO timestamp; the library lists routines in the order they were made */
  readonly createdAt: string;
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
