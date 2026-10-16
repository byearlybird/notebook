import { SplitView } from "$lib/components/page/split-view";
import { TimelinePage } from "$lib/components/features/workout/timeline-page";
import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/_home")({
  component: HomeLayout,
});

/** The timeline, beside the workout opened from it. */
function HomeLayout() {
  const atHome = useMatch({ from: "/_app/_home/", shouldThrow: false }) !== undefined;

  return (
    <SplitView listLabel="Timeline" list={<TimelinePage />} detailOpen={!atHome}>
      <Outlet />
    </SplitView>
  );
}
