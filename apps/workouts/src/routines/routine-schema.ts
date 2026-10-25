import { parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";
import type { ExerciseID } from "../exercises/exercise-schema";
import type { TrackExercise } from "../set-units";

/** A routine's ID, made by the device that created the routine. */
type RoutineID = Branded<string, "RoutineID">;
type RoutineExerciseID = Branded<string, "RoutineExerciseID">;

type Routine = {
  readonly id: RoutineID;
  readonly name: string;
  /** ISO timestamp; the library lists routines in the order they were made */
  readonly createdAt: string;
};

type RoutineExercise = TrackExercise & {
  readonly id: RoutineExerciseID;
  readonly routineId: RoutineID;
  readonly exerciseId: ExerciseID;
  readonly name: string;
  readonly sets: number;
  readonly order: number;
};

function parseRoutineID(value: unknown): Result<RoutineID, ParseError> {
  return parseID<RoutineID>(value, "routine ID");
}

const newRoutineID = (): RoutineID => crypto.randomUUID() as RoutineID;
const newRoutineExerciseID = (): RoutineExerciseID => crypto.randomUUID() as RoutineExerciseID;

export { newRoutineExerciseID, newRoutineID, parseRoutineID };
export type { Routine, RoutineExercise, RoutineExerciseID, RoutineID };
