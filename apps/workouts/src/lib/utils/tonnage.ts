import type { WorkoutSet } from "$lib/db/schema/workouts";

/** Weight moved in a set once it's complete, in lbs */
function setTonnage(set: WorkoutSet) {
  if (!set.isComplete) return 0;
  const lbs = set.weightUnit === "lbs" ? set.weight : set.weight * 2.20462;
  return set.count * lbs;
}

/** Weight moved across a workout's completed sets, in lbs */
function totalTonnage(sets: WorkoutSet[]) {
  let total = 0;
  for (const set of sets) total += setTonnage(set);
  return total;
}

export { setTonnage, totalTonnage };
