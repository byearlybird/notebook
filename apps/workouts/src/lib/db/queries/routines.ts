import { db } from "../db";

type RoutineInfo = {
  id: string;
  name: string;
  exercises: string[];
};

async function getRoutinesInfo(): Promise<RoutineInfo[]> {
  const [routines, exercises] = await Promise.all([
    db.routines.toArray(),
    // In each routine's own order, as the routine screen lists them
    db.routineExercises.toCollection().sortBy("order"),
  ]);

  const names = new Map<string, string[]>();
  for (const exercise of exercises) {
    names.set(exercise.routineId, [...(names.get(exercise.routineId) ?? []), exercise.name]);
  }

  return routines.map((routine) => ({
    id: routine.id,
    name: routine.name,
    exercises: names.get(routine.id) ?? [],
  }));
}

export { getRoutinesInfo };
export type { RoutineInfo };
