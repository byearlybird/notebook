import { useWorkoutsSpace } from "../db";
import type { RoutineID } from "../routines/routine-schema";
import { startWorkout } from "./workout-mutations";
import { useNavigate } from "@tanstack/react-router";
import { useRef } from "react";

/** Starts a workout from a routine and opens it. */
function useStartWorkout() {
  const space = useWorkoutsSpace();
  const navigate = useNavigate();
  // A second tap before navigation lands would start a duplicate workout
  const starting = useRef(false);

  return async (routineId: RoutineID) => {
    if (starting.current) return;
    starting.current = true;
    try {
      const workoutId = await startWorkout(space, routineId);
      await navigate({ to: "/workouts/$workoutId", params: { workoutId } });
    } finally {
      starting.current = false;
    }
  };
}

export { useStartWorkout };
