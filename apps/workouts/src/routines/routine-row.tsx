import { ListRow } from "@studio/ui";
import { Link } from "@tanstack/react-router";
import type { RoutineID } from "./routine-schema";

type Props = {
  routineId: RoutineID;
  name: string;
  exercises: string[];
};

/** A routine's name over a count of its exercises, and the exercises themselves in order */
export function RoutineRow({ routineId, name, exercises }: Props) {
  return (
    <ListRow
      render={<Link to="/routines/$routineId" params={{ routineId }} />}
      title={name}
      meta={`${exercises.length} ${exercises.length === 1 ? "exercise" : "exercises"}`}
      detail={exercises.length > 0 ? exercises.join(", ") : undefined}
    />
  );
}
