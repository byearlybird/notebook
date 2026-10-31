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
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  const json: unknown = await response.json();
  return orThrow(parseArray(json, parseItem, label), `Invalid data in ${url}`);
}

let cache: Promise<ExerciseData> | undefined;

/** Loads and validates the static exercise data once per session, or again after a failed load. */
function loadExerciseData(): Promise<ExerciseData> {
  if (cache) return cache;
  const loading = Promise.all([
    fetchParsed("/equipment.json", "equipment", parseDiscreteEquipment),
    fetchParsed("/muscles.json", "muscles", parseDiscreteMuscle),
    fetchParsed("/exercises.json", "exercises", parseExercise),
  ]).then(([allEquipment, allMuscles, allExercises]) => ({
    allEquipment,
    allMuscles,
    allExercises,
  }));
  cache = loading;
  // A load that fails offline, before the service worker has cached the files, can succeed later.
  loading.catch(() => {
    cache = undefined;
  });
  return loading;
}

export { loadExerciseData };
export type { ExerciseData };
