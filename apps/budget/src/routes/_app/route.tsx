import { useIsDesktop } from "@studio/ui";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Sidebar } from "../../page/sidebar";
import { TabNav } from "../../page/tab-nav";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

/**
 * The sidebar on desktop and the tab bar on phones. The sidebar isn't rendered
 * on phones, rather than hidden, so it doesn't keep reading every account's balance.
 */
function AppLayout() {
  const isDesktop = useIsDesktop();
  return (
    <div className="flex h-full">
      {isDesktop && <Sidebar />}
      <main className="h-full min-w-0 flex-1">
        <Outlet />
      </main>
      <TabNav />
    </div>
  );
}
