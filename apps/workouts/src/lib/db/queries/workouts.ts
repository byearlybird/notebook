import { setTonnage } from "$lib/utils/tonnage";
import type { ReadTx } from "../db";
import type { Workout, WorkoutSet } from "../schema/workouts";

type WorkoutInfo = Workout & {
  setCount: number;
  completeSets: number;
  /** Weight moved in completed sets, in lbs */
  tonnage: number;
};

async function readWorkoutsAndSets(
  tx: ReadTx,
  routineId?: string,
): Promise<[Workout[], WorkoutSet[]]> {
  const orderBy = { field: "startTime", direction: "desc" } as const;
  if (!routineId) {
    const workouts = await tx.query("workouts", { orderBy });
    const sets = await tx.query("workoutSets");
    return [workouts.data, sets.data];
  }
  const workouts = await tx.query("workouts", {
    filter: (q) => q.eq("routineId", routineId),
    orderBy,
  });
  if (workouts.data.length === 0) return [[], []];
  const sets = await tx.query("workoutSets", {
    filter: (q) => q.or(...workouts.data.map((workout) => q.eq("workoutId", workout.id))),
  });
  return [workouts.data, sets.data];
}

/** Workouts newest first, all of them or one routine's, with their set progress and tonnage */
async function readWorkoutsInfo(tx: ReadTx, routineId?: string): Promise<WorkoutInfo[]> {
  const [workouts, sets] = await readWorkoutsAndSets(tx, routineId);

  const stats = new Map<string, Omit<WorkoutInfo, keyof Workout>>();
  for (const set of sets) {
    const current = stats.get(set.workoutId) ?? { setCount: 0, completeSets: 0, tonnage: 0 };
    current.setCount += 1;
    if (set.isComplete) current.completeSets += 1;
    current.tonnage += setTonnage(set);
    stats.set(set.workoutId, current);
  }

  return workouts.map((workout) => ({
    ...workout,
    ...(stats.get(workout.id) ?? { setCount: 0, completeSets: 0, tonnage: 0 }),
  }));
}

export { readWorkoutsInfo };
export type { WorkoutInfo };
