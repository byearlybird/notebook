import { ConfirmHost } from "../page/confirm-host";
import { WORKOUTS_APP } from "../db";
import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <div className="h-full">
        <Outlet />
        <ConfirmHost />
      </div>
      <WelcomeDialog app={WORKOUTS_APP} />
      <UpdatePrompt app={WORKOUTS_APP} />
      <SaveFailedDialog />
    </>
  );
}
