import { db } from "../db";

/** Deletes a routine and its exercises; workouts started from it are kept. */
async function deleteRoutine(routineId: string) {
  return db.transaction("rw", [db.routines, db.routineExercises], async () => {
    await db.routineExercises.where("routineId").equals(routineId).delete();
    await db.routines.delete(routineId);
  });
}

export { deleteRoutine };
