import { RoutineListPage } from "$lib/components/features/routine/routine-list-page";
import { SplitView } from "$lib/components/page/split-view";
import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_routines")({
  component: RoutinesLayout,
});

/** The library, beside the routine opened from it. */
function RoutinesLayout() {
  const atLibrary = useMatch({ from: "/_app/_routines/library", shouldThrow: false }) !== undefined;

  return (
    <SplitView listLabel="Routines" list={<RoutineListPage />} detailOpen={!atLibrary}>
      <Outlet />
    </SplitView>
  );
}
