import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { parseOneOf } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

const WEIGHT_UNITS = ["kg", "lbs"] as const;
const COUNT_UNITS = ["reps", "sec"] as const;

type WeightUnit = (typeof WEIGHT_UNITS)[number];
type CountUnit = (typeof COUNT_UNITS)[number];

/**
 * What a set is measured in, shared by a routine's plan and a workout's logged
 * sets, whose record schemas spread its fields. A new set starts at 40 for 10
 * reps, before the lifter adjusts it; its weight unit is the app setting, which
 * the caller reads.
 */
const trackExerciseSchema = s.object({
  weight: s.default(s.number(), () => 40),
  count: s.default(s.number(), () => 10),
  weightUnit: s.enum(WEIGHT_UNITS),
  countUnit: s.default(s.enum(COUNT_UNITS), (): CountUnit => "reps"),
});
type TrackExercise = Infer<typeof trackExerciseSchema>;

function parseWeightUnit(value: unknown): Result<WeightUnit, ParseError> {
  return parseOneOf(WEIGHT_UNITS, value, "weight unit");
}

export { parseWeightUnit, trackExerciseSchema };
export type { CountUnit, TrackExercise, WeightUnit };
