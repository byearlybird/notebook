import { Sidebar } from "$lib/components/page/sidebar";
import { TabNav } from "$lib/components/page/tab-nav";
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

/** The sidebar on desktop and the tab bar on phones, each hidden at the other width. */
function AppLayout() {
  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="h-full min-w-0 flex-1">
        <Outlet />
      </main>
      <TabNav />
    </div>
  );
}
