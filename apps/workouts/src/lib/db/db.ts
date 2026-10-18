import {
  collection,
  openStarling,
  type,
  type ReadTransaction,
  type Space,
  type Starling,
} from "@byearlybird/starling-client";
import { useQuery, useStarling } from "@byearlybird/starling-react";
import type { DependencyList } from "react";
import type { Routine, RoutineExercise } from "./schema/routines";
import type { Workout, WorkoutExercise, WorkoutSet } from "./schema/workouts";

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

/** Opens the data on this device; it syncs once the user signs in and unlocks it in Settings. */
function openWorkouts(): Promise<WorkoutsStarling> {
  return openStarling({ name: "workouts", collections });
}

/** The data opened in main.tsx */
function useWorkoutsSpace(): WorkoutsSpace {
  return useStarling<WorkoutsStarling>().space;
}

/**
 * A read that reruns after every write to the collections it read. Undefined while it loads;
 * a failed read throws to the route's error boundary. `deps` lists every value `read` uses.
 */
function useLiveData<T>(read: (tx: ReadTx) => Promise<T>, deps: DependencyList): T | undefined {
  const space = useWorkoutsSpace();
  const query = useQuery(space, read, [space, ...deps]);
  if (query.kind === "error") throw query.error;
  return query.kind === "ready" ? query.data : undefined;
}

export { openWorkouts, useLiveData, useWorkoutsSpace };
export type { ReadTx, WorkoutsSpace, WorkoutsStarling };
