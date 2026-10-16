import { loadExerciseData } from "$lib/data/exercise-data";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_routines/routines/$routineId")({
  loader: () => loadExerciseData(),
});
