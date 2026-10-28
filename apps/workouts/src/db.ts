import { collection, openClient } from "@byearlybird/starling-client";
import type { ReadTransaction, Space, Client } from "@byearlybird/starling-client";
import { useClient } from "@byearlybird/starling-react";
import type { AppIdentity } from "@studio/app";
import { routineExerciseSchema, routineSchema } from "./routines/routine-schema";
import { workoutExerciseSchema, workoutSchema, workoutSetSchema } from "./workouts/workout-schema";

/**
 * Routines are the plans kept in the library; workouts are dated instances started from them.
 * Records are keyed by client-generated ids, and indexed by the parent each screen reads them by.
 */
const collections = {
  routines: collection({ schema: routineSchema, key: "id" }),
  routineExercises: collection({
    schema: routineExerciseSchema,
    key: "id",
    indexes: ["routineId"],
  }),
  workouts: collection({ schema: workoutSchema, key: "id", indexes: ["routineId"] }),
  workoutExercises: collection({
    schema: workoutExerciseSchema,
    key: "id",
    indexes: ["workoutId"],
  }),
  workoutSets: collection({ schema: workoutSetSchema, key: "id", indexes: ["workoutId"] }),
};

type WorkoutsSpace = Space<typeof collections>;
type WorkoutsClient = Client<typeof collections>;
type ReadTx = ReadTransaction<typeof collections>;

const WORKOUTS_APP: AppIdentity = { name: "Workouts", data: "routines and workouts" };

/** Opens the data on this device; it syncs once the user signs in and unlocks it in Settings. */
function openWorkouts(): Promise<WorkoutsClient> {
  return openClient({ name: "workouts", collections });
}

/** The data opened in main.tsx */
function useWorkoutsSpace(): WorkoutsSpace {
  return useClient<WorkoutsClient>().space;
}

export { openWorkouts, useWorkoutsSpace, WORKOUTS_APP };
export type { ReadTx, WorkoutsSpace, WorkoutsClient };
