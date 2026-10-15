import { db } from "../db";
import type { Workout, WorkoutSet } from "../schema/workouts";

type WorkoutInfo = Workout & {
  setCount: number;
  completeSets: number;
  /** Weight moved in completed sets, in lbs */
  tonnage: number;
};

function setTonnage(set: WorkoutSet) {
  if (!set.isComplete) return 0;
  const lbs = set.weightUnit === "lbs" ? set.weight : set.weight * 2.20462;
  return set.count * lbs;
}

async function readWorkoutsAndSets(routineId?: string) {
  if (!routineId) {
    return Promise.all([
      db.workouts.orderBy("startTime").reverse().toArray(),
      db.workoutSets.toArray(),
    ]);
  }
  const workouts = await db.workouts
    .where("routineId")
    .equals(routineId)
    .reverse()
    .sortBy("startTime");
  const sets = await db.workoutSets
    .where("workoutId")
    .anyOf(workouts.map((w) => w.id))
    .toArray();
  return [workouts, sets] as const;
}

/** Workouts newest first, all of them or one routine's, with their set progress and tonnage */
async function getWorkoutsInfo(routineId?: string): Promise<WorkoutInfo[]> {
  const [workouts, sets] = await readWorkoutsAndSets(routineId);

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

export { getWorkoutsInfo };
export type { WorkoutInfo };
