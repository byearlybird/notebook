import type { WorkoutsSpace } from "../db.ts";
import type { WeightUnit } from "../set-units.ts";

/** Starts a workout from a routine, copying its planned sets in as incomplete. */
function startWorkout(space: WorkoutsSpace, routineId: string): Promise<string> {
  return space.transaction(async (tx) => {
    const routine = await tx.get("routines", routineId);

    if (!routine) throw new Error("Routine not found");

    const exercises = await tx.query("routineExercises", {
      filter: (q) => q.eq("routineId", routine.id),
      orderBy: { field: "order" },
    });

    const workoutId = crypto.randomUUID();
    await tx.insert("workouts", {
      id: workoutId,
      routineId: routine.id,
      name: routine.name,
      startTime: new Date().toISOString(),
    });

    for (const [exerciseOrder, exercise] of exercises.data.entries()) {
      const workoutExerciseId = crypto.randomUUID();
      await tx.insert("workoutExercises", {
        id: workoutExerciseId,
        workoutId,
        exerciseId: exercise.exerciseId,
        name: exercise.name,
        order: exerciseOrder,
      });

      for (let setOrder = 0; setOrder < exercise.sets; setOrder++) {
        await tx.insert("workoutSets", {
          id: crypto.randomUUID(),
          workoutId,
          workoutExerciseId,
          exerciseId: exercise.exerciseId,
          weight: exercise.weight,
          count: exercise.count,
          weightUnit: exercise.weightUnit,
          countUnit: exercise.countUnit,
          isComplete: false,
          order: setOrder,
        });
      }
    }

    return workoutId;
  });
}

/** Adds a catalog exercise to a workout, with one set to start logging */
function addWorkoutExercise(
  space: WorkoutsSpace,
  workoutId: string,
  exercise: { id: string; name: string },
  weightUnit: WeightUnit,
) {
  return space.transaction(async (tx) => {
    const added = await tx.query("workoutExercises", {
      filter: (q) => q.eq("workoutId", workoutId),
    });
    const workoutExerciseId = crypto.randomUUID();
    await tx.insert("workoutExercises", {
      id: workoutExerciseId,
      workoutId,
      exerciseId: exercise.id,
      name: exercise.name,
      order: Math.max(-1, ...added.data.map((e) => e.order)) + 1,
    });

    await tx.insert("workoutSets", {
      id: crypto.randomUUID(),
      workoutId,
      workoutExerciseId,
      exerciseId: exercise.id,
      count: 10,
      weight: 40,
      weightUnit,
      countUnit: "reps",
      isComplete: false,
      order: 0,
    });
  });
}

/** Removes an exercise from a workout, with its sets */
function removeWorkoutExercise(space: WorkoutsSpace, workoutExerciseId: string) {
  return space.transaction(async (tx) => {
    const sets = await tx.query("workoutSets", {
      filter: (q) => q.eq("workoutExerciseId", workoutExerciseId),
    });
    for (const set of sets.data) await tx.delete("workoutSets", set.id);
    await tx.delete("workoutExercises", workoutExerciseId);
  });
}

function deleteWorkout(space: WorkoutsSpace, workoutId: string) {
  return space.transaction(async (tx) => {
    const sets = await tx.query("workoutSets", { filter: (q) => q.eq("workoutId", workoutId) });
    for (const set of sets.data) await tx.delete("workoutSets", set.id);
    const exercises = await tx.query("workoutExercises", {
      filter: (q) => q.eq("workoutId", workoutId),
    });
    for (const exercise of exercises.data) await tx.delete("workoutExercises", exercise.id);
    await tx.delete("workouts", workoutId);
  });
}

export { addWorkoutExercise, deleteWorkout, removeWorkoutExercise, startWorkout };
