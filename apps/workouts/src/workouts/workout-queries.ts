import { setTonnage } from "./tonnage";
import type { ReadTx } from "../db";
import type { RoutineID } from "../routines/routine-schema";
import type { Workout, WorkoutExercise, WorkoutID, WorkoutSet } from "./workout-schema";

type WorkoutInfo = Workout & {
  setCount: number;
  completeSets: number;
  /** Weight moved in completed sets, in lbs */
  tonnage: number;
  /** Exercise names, in the workout's own order */
  exercises: string[];
};

type WorkoutStats = Omit<WorkoutInfo, keyof Workout | "exercises">;
const NO_STATS: WorkoutStats = { setCount: 0, completeSets: 0, tonnage: 0 };

type WorkoutRecords = {
  workouts: Workout[];
  sets: WorkoutSet[];
  exercises: WorkoutExercise[];
};

/**
 * Every workout with its sets and exercises, or one routine's. The whole history
 * is read either way: it is small, and the workoutId index serves one workout at
 * a time, so a routine's would take a query per workout.
 */
async function readWorkoutRecords(tx: ReadTx, routineId?: RoutineID): Promise<WorkoutRecords> {
  const workouts = await tx.query("workouts", {
    orderBy: { field: "startTime", direction: "desc" },
  });
  const sets = await tx.query("workoutSets");
  const exercises = await tx.query("workoutExercises", { orderBy: { field: "order" } });
  if (!routineId) return { workouts: workouts, sets: sets, exercises: exercises };
  const routineWorkouts = workouts.filter((workout) => workout.routineId === routineId);
  const workoutIds = new Set(routineWorkouts.map((workout) => workout.id));
  return {
    workouts: routineWorkouts,
    sets: sets.filter((set) => workoutIds.has(set.workoutId)),
    exercises: exercises.filter((exercise) => workoutIds.has(exercise.workoutId)),
  };
}

/** Workouts newest first, all of them or one routine's, with their set progress, tonnage and exercises */
async function readWorkoutsInfo(tx: ReadTx, routineId?: RoutineID): Promise<WorkoutInfo[]> {
  const { workouts, sets, exercises } = await readWorkoutRecords(tx, routineId);

  const stats = new Map<WorkoutID, WorkoutStats>();
  for (const set of sets) {
    const current = stats.get(set.workoutId) ?? { ...NO_STATS };
    current.setCount += 1;
    if (set.isComplete) current.completeSets += 1;
    current.tonnage += setTonnage(set);
    stats.set(set.workoutId, current);
  }

  const names = new Map<WorkoutID, string[]>();
  for (const exercise of exercises) {
    const listed = names.get(exercise.workoutId);
    if (listed) listed.push(exercise.name);
    else names.set(exercise.workoutId, [exercise.name]);
  }

  return workouts.map((workout) => ({
    ...workout,
    ...(stats.get(workout.id) ?? NO_STATS),
    exercises: names.get(workout.id) ?? [],
  }));
}

export { readWorkoutsInfo };
export type { WorkoutInfo };
