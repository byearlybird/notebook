import { parseOneOf } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

const WEIGHT_UNITS = ["kg", "lbs"] as const;

type WeightUnit = (typeof WEIGHT_UNITS)[number];
type CountUnit = "reps" | "sec";

/** What a set is measured in, shared by a routine's plan and a workout's logged sets */
type TrackExercise = {
  readonly weight: number;
  readonly count: number;
  readonly weightUnit: WeightUnit;
  readonly countUnit: CountUnit;
};

function parseWeightUnit(value: unknown): Result<WeightUnit, ParseError> {
  return parseOneOf(WEIGHT_UNITS, value, "weight unit");
}

/** What a set starts as, in a routine's plan or logged, before the lifter adjusts it; the weight unit is the app setting */
const DEFAULT_SET = { weight: 40, count: 10, countUnit: "reps" } as const satisfies Omit<
  TrackExercise,
  "weightUnit"
>;

export { DEFAULT_SET, parseWeightUnit };
export type { CountUnit, TrackExercise, WeightUnit };
