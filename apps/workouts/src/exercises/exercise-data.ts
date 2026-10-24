import { parseDiscreteEquipment, parseDiscreteMuscle, parseExercise } from "./exercise-schema";
import type { DiscreteEquipment, DiscreteMuscle, Exercise } from "./exercise-schema";
import { orThrow, parseArray } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

type ExerciseData = {
  allEquipment: DiscreteEquipment[];
  allMuscles: DiscreteMuscle[];
  allExercises: Exercise[];
};

/** The app's own static data, so a file that fails to parse is a bug no caller can handle. */
async function fetchParsed<T>(
  url: string,
  label: string,
  parseItem: (item: unknown) => Result<T, ParseError>,
): Promise<T[]> {
  const json: unknown = await fetch(url).then((response) => response.json());
  return orThrow(parseArray(json, parseItem, label), `Invalid data in ${url}`);
}

let cache: Promise<ExerciseData> | undefined;

/** Loads and validates the static exercise data once per session. */
function loadExerciseData(): Promise<ExerciseData> {
  cache ??= Promise.all([
    fetchParsed("/equipment.json", "equipment", parseDiscreteEquipment),
    fetchParsed("/muscles.json", "muscles", parseDiscreteMuscle),
    fetchParsed("/exercises.json", "exercises", parseExercise),
  ]).then(([allEquipment, allMuscles, allExercises]) => ({
    allEquipment,
    allMuscles,
    allExercises,
  }));

  return cache;
}

export { loadExerciseData };
export type { ExerciseData };
