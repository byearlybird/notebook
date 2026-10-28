import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { ExerciseID } from "../exercises/exercise-schema";
import { trackExerciseSchema } from "../set-units";

/** A routine's ID, made by the device that created the routine. */
type RoutineID = Branded<string, "RoutineID">;
type RoutineExerciseID = Branded<string, "RoutineExerciseID">;

const newRoutineID = (): RoutineID => crypto.randomUUID() as RoutineID;
const newRoutineExerciseID = (): RoutineExerciseID => crypto.randomUUID() as RoutineExerciseID;

const routineSchema = s.object({
  id: s.default(s.string<RoutineID>(), newRoutineID),
  name: s.string(),
  /** ISO timestamp; the library lists routines in the order they were made */
  createdAt: s.default(s.string(), () => new Date().toISOString()),
});
type Routine = Infer<typeof routineSchema>;

const routineExerciseSchema = s.object({
  ...trackExerciseSchema.fields,
  id: s.default(s.string<RoutineExerciseID>(), newRoutineExerciseID),
  routineId: s.string<RoutineID>(),
  exerciseId: s.string<ExerciseID>(),
  name: s.string(),
  sets: s.default(s.number(), () => 3),
  order: s.number(),
});
type RoutineExercise = Infer<typeof routineExerciseSchema>;

function parseRoutineID(value: unknown): Result<RoutineID, ParseError> {
  return parseID<RoutineID>(value, "routine ID");
}

export { parseRoutineID, routineExerciseSchema, routineSchema };
export type { Routine, RoutineExercise, RoutineExerciseID, RoutineID };
