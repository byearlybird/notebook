import { loadExerciseData } from "../../../../../exercises/exercise-data";
import { parseRoutineID } from "../../../../../routines/routine-schema";
import type { RoutineID } from "../../../../../routines/routine-schema";
import { orThrow } from "@studio/utils";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_routines/routines/$routineId")({
  params: {
    parse: ({ routineId }): { routineId: RoutineID } => ({
      routineId: orThrow(parseRoutineID(routineId), "Routine link"),
    }),
    stringify: ({ routineId }) => ({ routineId }),
  },
  loader: () => loadExerciseData(),
});
