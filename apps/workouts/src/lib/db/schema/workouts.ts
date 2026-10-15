import type { TrackExercise } from "./common";

type Workout = {
  readonly id: string;
  readonly routineId: string;
  readonly name: string;
  readonly startTime: Date;
};

type WorkoutExercise = {
  readonly id: string;
  readonly workoutId: string;
  readonly exerciseId: string;
  readonly name: string;
};

type WorkoutSet = TrackExercise & {
  readonly id: string;
  readonly workoutId: string;
  readonly workoutExerciseId: string;
  readonly exerciseId: string;
  readonly isComplete: boolean;
};

export type { Workout, WorkoutExercise, WorkoutSet };
