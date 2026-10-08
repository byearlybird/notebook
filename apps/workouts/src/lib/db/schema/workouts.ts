import { z } from "zod";
import { trackExerciseSchema } from "./common";

const workoutSchema = z.object({
  id: z.string(),
  routineId: z.string(),
  name: z.string(),
  startTime: z.date(),
});

const workoutExerciseSchema = z.object({
  id: z.string(),
  workoutId: z.string(),
  exerciseId: z.string(),
  name: z.string(),
});

const workoutSetSchema = trackExerciseSchema.extend({
  id: z.string(),
  workoutId: z.string(),
  workoutExerciseId: z.string(),
  exerciseId: z.string(),
  isComplete: z.boolean(),
});

type Workout = z.infer<typeof workoutSchema>;
type WorkoutExercise = z.infer<typeof workoutExerciseSchema>;
type WorkoutSet = z.infer<typeof workoutSetSchema>;

export { workoutExerciseSchema, workoutSchema, workoutSetSchema };
export type { Workout, WorkoutExercise, WorkoutSet };
