import { loadExerciseData } from "../../../../exercises/exercise-data.ts";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_home/workouts")({
  loader: () => loadExerciseData(),
});
