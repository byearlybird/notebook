import type { ReadTx } from "../db";
import type { RoutineID } from "./routine-schema";

type RoutineInfo = {
  id: RoutineID;
  name: string;
  exercises: string[];
};

async function readRoutinesInfo(tx: ReadTx): Promise<RoutineInfo[]> {
  const routines = await tx.query("routines", { orderBy: { field: "createdAt" } });
  // In each routine's own order, as the routine screen lists them
  const exercises = await tx.query("routineExercises", { orderBy: { field: "order" } });

  const names = new Map<RoutineID, string[]>();
  for (const exercise of exercises) {
    const listed = names.get(exercise.routineId);
    if (listed) listed.push(exercise.name);
    else names.set(exercise.routineId, [exercise.name]);
  }

  return routines.map((routine) => ({
    id: routine.id,
    name: routine.name,
    exercises: names.get(routine.id) ?? [],
  }));
}

export { readRoutinesInfo };
export type { RoutineInfo };
