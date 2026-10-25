import type { WorkoutsSpace } from "../db";
import type { ExerciseID } from "../exercises/exercise-schema";
import type { RoutineExerciseID, RoutineID } from "./routine-schema";

/** Deletes a routine and its exercises; workouts started from it are kept. */
function deleteRoutine(space: WorkoutsSpace, routineId: RoutineID) {
  return space.transaction(async (tx) => {
    const exercises = await tx.query("routineExercises", {
      where: { routineId },
    });
    for (const exercise of exercises) await tx.delete("routineExercises", exercise.id);
    await tx.delete("routines", routineId);
  });
}

/** Removes a catalog exercise from a routine */
function removeRoutineExercise(space: WorkoutsSpace, routineId: RoutineID, exerciseId: ExerciseID) {
  return space.transaction(async (tx) => {
    const exercises = await tx.query("routineExercises", {
      where: { routineId, exerciseId },
    });
    for (const exercise of exercises) await tx.delete("routineExercises", exercise.id);
  });
}

/** Renumbers every exercise, so older routines with gaps or ties end up in order */
function reorderRoutineExercises(space: WorkoutsSpace, orderedIds: RoutineExerciseID[]) {
  return space.transaction(async (tx) => {
    for (const [order, id] of orderedIds.entries()) {
      await tx.update("routineExercises", id, { order });
    }
  });
}

export { deleteRoutine, removeRoutineExercise, reorderRoutineExercises };
