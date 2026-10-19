import { loadExerciseData } from "../../../../../exercises/exercise-data.ts";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_routines/routines/$routineId")({
  loader: () => loadExerciseData(),
});
