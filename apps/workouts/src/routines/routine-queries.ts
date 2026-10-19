import type { ReadTx } from "../db.ts";

type RoutineInfo = {
  id: string;
  name: string;
  exercises: string[];
};

async function readRoutinesInfo(tx: ReadTx): Promise<RoutineInfo[]> {
  const routines = await tx.query("routines", { orderBy: { field: "createdAt" } });
  // In each routine's own order, as the routine screen lists them
  const exercises = await tx.query("routineExercises", { orderBy: { field: "order" } });

  const names = new Map<string, string[]>();
  for (const exercise of exercises.data) {
    names.set(exercise.routineId, [...(names.get(exercise.routineId) ?? []), exercise.name]);
  }

  return routines.data.map((routine) => ({
    id: routine.id,
    name: routine.name,
    exercises: names.get(routine.id) ?? [],
  }));
}

export { readRoutinesInfo };
export type { RoutineInfo };
