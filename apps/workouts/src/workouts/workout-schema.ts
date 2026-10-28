import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { ExerciseID } from "../exercises/exercise-schema";
import type { RoutineID } from "../routines/routine-schema";
import { trackExerciseSchema } from "../set-units";

/** A workout's ID, made by the device that started the workout. */
type WorkoutID = Branded<string, "WorkoutID">;
type WorkoutExerciseID = Branded<string, "WorkoutExerciseID">;
type WorkoutSetID = Branded<string, "WorkoutSetID">;

const newWorkoutID = (): WorkoutID => crypto.randomUUID() as WorkoutID;
const newWorkoutExerciseID = (): WorkoutExerciseID => crypto.randomUUID() as WorkoutExerciseID;
const newWorkoutSetID = (): WorkoutSetID => crypto.randomUUID() as WorkoutSetID;

const workoutSchema = s.object({
  id: s.default(s.string<WorkoutID>(), newWorkoutID),
  routineId: s.string<RoutineID>(),
  name: s.string(),
  /** ISO timestamp */
  startTime: s.default(s.string(), () => new Date().toISOString()),
});
type Workout = Infer<typeof workoutSchema>;

const workoutExerciseSchema = s.object({
  id: s.default(s.string<WorkoutExerciseID>(), newWorkoutExerciseID),
  workoutId: s.string<WorkoutID>(),
  exerciseId: s.string<ExerciseID>(),
  name: s.string(),
  /** Position within the workout */
  order: s.number(),
});
type WorkoutExercise = Infer<typeof workoutExerciseSchema>;

const workoutSetSchema = s.object({
  ...trackExerciseSchema.fields,
  id: s.default(s.string<WorkoutSetID>(), newWorkoutSetID),
  workoutId: s.string<WorkoutID>(),
  workoutExerciseId: s.string<WorkoutExerciseID>(),
  exerciseId: s.string<ExerciseID>(),
  isComplete: s.default(s.boolean(), () => false),
  /** Position among its exercise's sets */
  order: s.number(),
});
type WorkoutSet = Infer<typeof workoutSetSchema>;

function parseWorkoutID(value: unknown): Result<WorkoutID, ParseError> {
  return parseID<WorkoutID>(value, "workout ID");
}

export { parseWorkoutID, workoutExerciseSchema, workoutSchema, workoutSetSchema };
export type { Workout, WorkoutExercise, WorkoutExerciseID, WorkoutID, WorkoutSet, WorkoutSetID };
