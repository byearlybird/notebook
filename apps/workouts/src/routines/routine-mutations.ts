import type { WorkoutsSpace } from "../db.ts";

/** Deletes a routine and its exercises; workouts started from it are kept. */
function deleteRoutine(space: WorkoutsSpace, routineId: string) {
  return space.transaction(async (tx) => {
    const exercises = await tx.query("routineExercises", {
      filter: (q) => q.eq("routineId", routineId),
    });
    for (const exercise of exercises.data) await tx.delete("routineExercises", exercise.id);
    await tx.delete("routines", routineId);
  });
}

/** Removes a catalog exercise from a routine */
function removeRoutineExercise(space: WorkoutsSpace, routineId: string, exerciseId: string) {
  return space.transaction(async (tx) => {
    const exercises = await tx.query("routineExercises", {
      filter: (q) => q.and(q.eq("routineId", routineId), q.eq("exerciseId", exerciseId)),
    });
    for (const exercise of exercises.data) await tx.delete("routineExercises", exercise.id);
  });
}

/** Renumbers every exercise, so older routines with gaps or ties end up in order */
function reorderRoutineExercises(space: WorkoutsSpace, orderedIds: string[]) {
  return space.transaction(async (tx) => {
    for (const [order, id] of orderedIds.entries()) {
      await tx.update("routineExercises", id, { order });
    }
  });
}

export { deleteRoutine, removeRoutineExercise, reorderRoutineExercises };
