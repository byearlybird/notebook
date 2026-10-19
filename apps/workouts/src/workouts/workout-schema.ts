import type { TrackExercise } from "../set-units.ts";

type Workout = {
  readonly id: string;
  readonly routineId: string;
  readonly name: string;
  /** ISO timestamp */
  readonly startTime: string;
};

type WorkoutExercise = {
  readonly id: string;
  readonly workoutId: string;
  readonly exerciseId: string;
  readonly name: string;
  /** Position within the workout */
  readonly order: number;
};

type WorkoutSet = TrackExercise & {
  readonly id: string;
  readonly workoutId: string;
  readonly workoutExerciseId: string;
  readonly exerciseId: string;
  readonly isComplete: boolean;
  /** Position among its exercise's sets */
  readonly order: number;
};

export type { Workout, WorkoutExercise, WorkoutSet };
