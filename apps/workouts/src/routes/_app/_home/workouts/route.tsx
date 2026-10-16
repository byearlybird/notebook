import { loadExerciseData } from "$lib/data/exercise-data";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_home/workouts")({
  loader: () => loadExerciseData(),
});
