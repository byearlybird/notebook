import type { WorkoutsSpace } from "../db";
import { DEFAULT_SET } from "../set-units";
import type { WeightUnit } from "../set-units";
import type { ExerciseID } from "../exercises/exercise-schema";
import type { RoutineID } from "../routines/routine-schema";
import { newWorkoutExerciseID, newWorkoutID, newWorkoutSetID } from "./workout-schema";
import type { WorkoutExercise, WorkoutID } from "./workout-schema";

/** Starts a workout from a routine, copying its planned sets in as incomplete. */
function startWorkout(space: WorkoutsSpace, routineId: RoutineID): Promise<WorkoutID> {
  return space.transaction(async (tx) => {
    const routine = await tx.get("routines", routineId);

    if (!routine) throw new Error("Routine not found");

    const exercises = await tx.query("routineExercises", {
      where: { routineId: routine.id },
      orderBy: { field: "order" },
    });

    const workoutId = newWorkoutID();
    await tx.insert("workouts", {
      id: workoutId,
      routineId: routine.id,
      name: routine.name,
      startTime: new Date().toISOString(),
    });

    for (const [exerciseOrder, exercise] of exercises.entries()) {
      const workoutExerciseId = newWorkoutExerciseID();
      await tx.insert("workoutExercises", {
        id: workoutExerciseId,
        workoutId,
        exerciseId: exercise.exerciseId,
        name: exercise.name,
        order: exerciseOrder,
      });

      for (let setOrder = 0; setOrder < exercise.sets; setOrder++) {
        await tx.insert("workoutSets", {
          id: newWorkoutSetID(),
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
  workoutId: WorkoutID,
  exercise: { id: ExerciseID; name: string },
  weightUnit: WeightUnit,
) {
  return space.transaction(async (tx) => {
    const added = await tx.query("workoutExercises", {
      where: { workoutId },
    });
    const workoutExerciseId = newWorkoutExerciseID();
    await tx.insert("workoutExercises", {
      id: workoutExerciseId,
      workoutId,
      exerciseId: exercise.id,
      name: exercise.name,
      order: Math.max(-1, ...added.map((e) => e.order)) + 1,
    });

    await tx.insert("workoutSets", {
      id: newWorkoutSetID(),
      workoutId,
      workoutExerciseId,
      exerciseId: exercise.id,
      ...DEFAULT_SET,
      weightUnit,
      isComplete: false,
      order: 0,
    });
  });
}

/** Removes an exercise from a workout, with its sets */
function removeWorkoutExercise(space: WorkoutsSpace, exercise: WorkoutExercise) {
  return space.transaction(async (tx) => {
    // By workoutId too, which is indexed, so this reads only the workout's sets.
    const sets = await tx.query("workoutSets", {
      where: { workoutId: exercise.workoutId, workoutExerciseId: exercise.id },
    });
    for (const set of sets) await tx.delete("workoutSets", set.id);
    await tx.delete("workoutExercises", exercise.id);
  });
}

function deleteWorkout(space: WorkoutsSpace, workoutId: WorkoutID) {
  return space.transaction(async (tx) => {
    const sets = await tx.query("workoutSets", { where: { workoutId } });
    for (const set of sets) await tx.delete("workoutSets", set.id);
    const exercises = await tx.query("workoutExercises", {
      where: { workoutId },
    });
    for (const exercise of exercises) await tx.delete("workoutExercises", exercise.id);
    await tx.delete("workouts", workoutId);
  });
}

export { addWorkoutExercise, deleteWorkout, removeWorkoutExercise, startWorkout };
