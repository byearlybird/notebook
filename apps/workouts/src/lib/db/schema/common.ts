import { z } from "zod";

const weightUnitSchema = z.union([z.literal("kg"), z.literal("lbs")]);
const countUnitSchema = z.union([z.literal("reps"), z.literal("sec")]);

/** What a set is measured in, shared by a routine's plan and a workout's logged sets */
const trackExerciseSchema = z.object({
  weight: z.number().gte(0),
  count: z.number().gte(0),
  weightUnit: weightUnitSchema,
  countUnit: countUnitSchema,
});

type WeightUnit = z.infer<typeof weightUnitSchema>;
type CountUnit = z.infer<typeof countUnitSchema>;

export { countUnitSchema, trackExerciseSchema, weightUnitSchema };
export type { CountUnit, WeightUnit };
