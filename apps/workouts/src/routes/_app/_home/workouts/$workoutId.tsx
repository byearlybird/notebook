import { WorkoutPage } from "../../../../workouts/workout-page";
import { parseWorkoutID } from "../../../../workouts/workout-schema";
import type { WorkoutID } from "../../../../workouts/workout-schema";
import { orThrow } from "@studio/utils";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";

// Exercise data is loaded once by the parent /workouts route
const workoutsRoute = getRouteApi("/_app/_home/workouts");

export const Route = createFileRoute("/_app/_home/workouts/$workoutId")({
  params: {
    parse: ({ workoutId }): { workoutId: WorkoutID } => ({
      workoutId: orThrow(parseWorkoutID(workoutId), "Workout link"),
    }),
    stringify: ({ workoutId }) => ({ workoutId }),
  },
  // On desktop one workout replaces another in place; start each from a clean slate
  remountDeps: ({ params }) => params,
  component: WorkoutRoute,
});

function WorkoutRoute() {
  const { workoutId } = Route.useParams();
  const { allExercises } = workoutsRoute.useLoaderData();
  return <WorkoutPage workoutId={workoutId} allExercises={allExercises} />;
}
