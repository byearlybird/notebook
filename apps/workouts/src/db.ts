import {
  collection,
  openStarling,
  type,
  type ReadTransaction,
  type Space,
  type Starling,
} from "@byearlybird/starling-client";
import { useStarling } from "@byearlybird/starling-react";
import type { AppIdentity } from "@studio/app";
import type { Routine, RoutineExercise } from "./routines/routine-schema.ts";
import type { Workout, WorkoutExercise, WorkoutSet } from "./workouts/workout-schema.ts";

/**
 * Routines are the plans kept in the library; workouts are dated instances started from them.
 * Records are keyed by client-generated ids, and indexed by the parent each screen reads them by.
 */
const collections = {
  routines: collection({ schema: type<Routine>(), key: "id" }),
  routineExercises: collection({
    schema: type<RoutineExercise>(),
    key: "id",
    indexes: ["routineId"],
  }),
  workouts: collection({ schema: type<Workout>(), key: "id", indexes: ["routineId"] }),
  workoutExercises: collection({
    schema: type<WorkoutExercise>(),
    key: "id",
    indexes: ["workoutId"],
  }),
  workoutSets: collection({ schema: type<WorkoutSet>(), key: "id", indexes: ["workoutId"] }),
};

type WorkoutsSpace = Space<typeof collections>;
type WorkoutsStarling = Starling<typeof collections>;
type ReadTx = ReadTransaction<typeof collections>;

const WORKOUTS_APP: AppIdentity = { name: "Workouts", data: "routines and workouts" };

/** Opens the data on this device; it syncs once the user signs in and unlocks it in Settings. */
function openWorkouts(): Promise<WorkoutsStarling> {
  return openStarling({ name: "workouts", collections });
}

/** The data opened in main.tsx */
function useWorkoutsSpace(): WorkoutsSpace {
  return useStarling<WorkoutsStarling>().space;
}

export { openWorkouts, useWorkoutsSpace, WORKOUTS_APP };
export type { ReadTx, WorkoutsSpace, WorkoutsStarling };
