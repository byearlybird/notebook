import { RoutinePage } from "../../../../../routines/routine-page.tsx";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";

type Search = {
  /** Open the catalog straight away, e.g. right after creating a routine */
  add?: boolean;
};

// Exercise data is loaded once by the parent /routines/$routineId route
const routineRoute = getRouteApi("/_app/_routines/routines/$routineId");

export const Route = createFileRoute("/_app/_routines/routines/$routineId/")({
  // On desktop one routine replaces another in place; start each from a clean slate
  remountDeps: ({ params }) => params,
  validateSearch: (search: Record<string, unknown>): Search => ({
    add: search.add === true || search.add === "true" ? true : undefined,
  }),
  component: RoutineRoute,
});

function RoutineRoute() {
  const { routineId } = Route.useParams();
  const { add } = Route.useSearch();
  const exerciseData = routineRoute.useLoaderData();
  return <RoutinePage routineId={routineId} add={add} {...exerciseData} />;
}
