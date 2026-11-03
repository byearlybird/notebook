import { SplitView } from "@studio/app";
import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { ListNav } from "../../lists/list-nav";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

/** The lists beside whatever is open from them: on phones, the lists are the home screen. */
function AppLayout() {
  const atHome = useMatch({ from: "/_app/", shouldThrow: false }) !== undefined;
  return (
    <SplitView listLabel="Lists" list={<ListNav />} detailOpen={!atHome} listWidth="narrow">
      <Outlet />
    </SplitView>
  );
}
