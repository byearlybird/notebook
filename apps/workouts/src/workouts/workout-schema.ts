import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { ExerciseID } from "../exercises/exercise-schema";
import type { RoutineID } from "../routines/routine-schema";
import type { TrackExercise } from "../set-units";

/** A workout's ID, made by the device that started the workout. */
type WorkoutID = Branded<string, "WorkoutID">;
type WorkoutExerciseID = Branded<string, "WorkoutExerciseID">;
type WorkoutSetID = Branded<string, "WorkoutSetID">;

type Workout = {
  readonly id: WorkoutID;
  readonly routineId: RoutineID;
  readonly name: string;
  /** ISO timestamp */
  readonly startTime: string;
};

type WorkoutExercise = {
  readonly id: WorkoutExerciseID;
  readonly workoutId: WorkoutID;
  readonly exerciseId: ExerciseID;
  readonly name: string;
  /** Position within the workout */
  readonly order: number;
};

type WorkoutSet = TrackExercise & {
  readonly id: WorkoutSetID;
  readonly workoutId: WorkoutID;
  readonly workoutExerciseId: WorkoutExerciseID;
  readonly exerciseId: ExerciseID;
  readonly isComplete: boolean;
  /** Position among its exercise's sets */
  readonly order: number;
};

function parseWorkoutID(value: unknown): Result<WorkoutID, ParseError> {
  return parseID<WorkoutID>(value, "workout ID");
}

const newWorkoutID = (): WorkoutID => crypto.randomUUID() as WorkoutID;
const newWorkoutExerciseID = (): WorkoutExerciseID => crypto.randomUUID() as WorkoutExerciseID;
const newWorkoutSetID = (): WorkoutSetID => crypto.randomUUID() as WorkoutSetID;

export { newWorkoutExerciseID, newWorkoutID, newWorkoutSetID, parseWorkoutID };
export type { Workout, WorkoutExercise, WorkoutExerciseID, WorkoutID, WorkoutSet, WorkoutSetID };
