import { setTonnage } from "./tonnage.ts";
import type { ReadTx } from "../db.ts";
import type { Workout, WorkoutExercise, WorkoutSet } from "./workout-schema.ts";

type WorkoutInfo = Workout & {
  setCount: number;
  completeSets: number;
  /** Weight moved in completed sets, in lbs */
  tonnage: number;
  /** Exercise names, in the workout's own order */
  exercises: string[];
};

type WorkoutRecords = {
  workouts: Workout[];
  sets: WorkoutSet[];
  exercises: WorkoutExercise[];
};

async function readWorkoutRecords(tx: ReadTx, routineId?: string): Promise<WorkoutRecords> {
  const orderBy = { field: "startTime", direction: "desc" } as const;
  const exerciseOrder = { field: "order" } as const;
  if (!routineId) {
    const workouts = await tx.query("workouts", { orderBy });
    const sets = await tx.query("workoutSets");
    const exercises = await tx.query("workoutExercises", { orderBy: exerciseOrder });
    return { workouts: workouts.data, sets: sets.data, exercises: exercises.data };
  }
  const workouts = await tx.query("workouts", {
    filter: (q) => q.eq("routineId", routineId),
    orderBy,
  });
  if (workouts.data.length === 0) return { workouts: [], sets: [], exercises: [] };
  const sets = await tx.query("workoutSets", {
    filter: (q) => q.or(...workouts.data.map((workout) => q.eq("workoutId", workout.id))),
  });
  const exercises = await tx.query("workoutExercises", {
    filter: (q) => q.or(...workouts.data.map((workout) => q.eq("workoutId", workout.id))),
    orderBy: exerciseOrder,
  });
  return { workouts: workouts.data, sets: sets.data, exercises: exercises.data };
}

/** Workouts newest first, all of them or one routine's, with their set progress, tonnage and exercises */
async function readWorkoutsInfo(tx: ReadTx, routineId?: string): Promise<WorkoutInfo[]> {
  const { workouts, sets, exercises } = await readWorkoutRecords(tx, routineId);

  const stats = new Map<string, Omit<WorkoutInfo, keyof Workout | "exercises">>();
  for (const set of sets) {
    const current = stats.get(set.workoutId) ?? { setCount: 0, completeSets: 0, tonnage: 0 };
    current.setCount += 1;
    if (set.isComplete) current.completeSets += 1;
    current.tonnage += setTonnage(set);
    stats.set(set.workoutId, current);
  }

  const names = new Map<string, string[]>();
  for (const exercise of exercises) {
    names.set(exercise.workoutId, [...(names.get(exercise.workoutId) ?? []), exercise.name]);
  }

  return workouts.map((workout) => ({
    ...workout,
    ...(stats.get(workout.id) ?? { setCount: 0, completeSets: 0, tonnage: 0 }),
    exercises: names.get(workout.id) ?? [],
  }));
}

export { readWorkoutsInfo };
export type { WorkoutInfo };
