import { ConfirmHost } from "../page/confirm-host";
import { WORKOUTS_APP } from "../db";
import { IconContext } from "@phosphor-icons/react";
import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <IconContext value={{ size: 24, weight: "bold" }}>
      <div className="h-full">
        <Outlet />
        <ConfirmHost />
      </div>
      <WelcomeDialog app={WORKOUTS_APP} />
      <UpdatePrompt app={WORKOUTS_APP} />
      <SaveFailedDialog />
    </IconContext>
  );
}
