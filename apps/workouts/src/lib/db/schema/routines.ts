import { z } from "zod";
import { trackExerciseSchema } from "./common";

const routineSchema = z.object({
  id: z.string(),
  name: z.string(),
});

const routineExerciseSchema = trackExerciseSchema.extend({
  id: z.string(),
  routineId: z.string(),
  exerciseId: z.string(),
  name: z.string(),
  sets: z.number().gte(0),
  order: z.number().gte(0),
});

type Routine = z.infer<typeof routineSchema>;
type RoutineExercise = z.infer<typeof routineExerciseSchema>;

export { routineExerciseSchema, routineSchema };
export type { Routine, RoutineExercise };
