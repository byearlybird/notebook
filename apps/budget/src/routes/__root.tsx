import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { BUDGET_APP } from "../db";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <div className="h-full">
        <Outlet />
      </div>
      <WelcomeDialog app={BUDGET_APP} />
      <UpdatePrompt app={BUDGET_APP} />
      <SaveFailedDialog />
    </>
  );
}
