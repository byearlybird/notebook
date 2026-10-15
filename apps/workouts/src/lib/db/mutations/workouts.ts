import { db } from "../db";
import type { WeightUnit } from "../schema/common";

/** Starts a workout from a routine, copying its planned sets in as incomplete. */
async function startWorkout(routineId: string): Promise<string> {
  return db.transaction(
    "rw",
    [db.routines, db.routineExercises, db.workouts, db.workoutExercises, db.workoutSets],
    async (tx) => {
      const routine = await tx.routines.get(routineId);

      if (!routine) throw new Error("Routine not found");

      const exercises = await tx.routineExercises
        .where("routineId")
        .equals(routine.id)
        .sortBy("order");

      const workoutId = await tx.workouts.add({
        routineId: routine.id,
        name: routine.name,
        startTime: new Date(),
      });

      const workoutExerciseIds = await tx.workoutExercises.bulkAdd(
        exercises.map((exercise) => ({
          workoutId,
          exerciseId: exercise.exerciseId,
          name: exercise.name,
        })),
        { allKeys: true },
      );

      await tx.workoutSets.bulkAdd(
        exercises.flatMap((exercise, i) =>
          Array.from({ length: exercise.sets }, () => ({
            workoutId,
            workoutExerciseId: workoutExerciseIds[i],
            exerciseId: exercise.exerciseId,
            weight: exercise.weight,
            count: exercise.count,
            weightUnit: exercise.weightUnit,
            countUnit: exercise.countUnit,
            isComplete: false,
          })),
        ),
      );

      return workoutId;
    },
  );
}

/** Adds a catalog exercise to a workout, with one set to start logging */
async function addWorkoutExercise(
  workoutId: string,
  exercise: { id: string; name: string },
  weightUnit: WeightUnit,
) {
  return db.transaction("rw", [db.workoutExercises, db.workoutSets], async () => {
    const workoutExerciseId = await db.workoutExercises.add({
      workoutId,
      exerciseId: exercise.id,
      name: exercise.name,
    });

    await db.workoutSets.add({
      workoutId,
      workoutExerciseId,
      exerciseId: exercise.id,
      count: 10,
      weight: 40,
      weightUnit,
      countUnit: "reps",
      isComplete: false,
    });
  });
}

async function deleteWorkout(workoutId: string) {
  return db.transaction("rw", [db.workouts, db.workoutSets, db.workoutExercises], async () => {
    await db.workoutSets.where("workoutId").equals(workoutId).delete();
    await db.workoutExercises.where("workoutId").equals(workoutId).delete();
    await db.workouts.delete(workoutId);
  });
}

export { addWorkoutExercise, deleteWorkout, startWorkout };
