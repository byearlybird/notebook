import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { useCalendarRefresh } from "../calendar/calendar-store";
import { NOTEBOOK_APP } from "../db";
import { NavSidebar } from "../layout/nav-sidebar";
import { TabNav } from "../layout/tab-nav";
import { NotebookSearch } from "../search/search-palette";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  useCalendarRefresh();
  return (
    <div className="flex h-full flex-col overflow-hidden lg:flex-row lg:pt-[env(safe-area-inset-top)]">
      <NavSidebar />
      <Outlet />
      <TabNav />
      <NotebookSearch />
      <WelcomeDialog app={NOTEBOOK_APP} />
      <UpdatePrompt app={NOTEBOOK_APP} />
      <SaveFailedDialog />
    </div>
  );
}
