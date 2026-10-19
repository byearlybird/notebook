import { ConfirmHost } from "../page/confirm-host.tsx";
import { WORKOUTS_APP } from "../db.ts";
import { IconContext } from "@phosphor-icons/react";
import { UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <IconContext.Provider value={{ size: 24, weight: "bold" }}>
      <div className="h-full">
        <Outlet />
        <ConfirmHost />
      </div>
      <WelcomeDialog app={WORKOUTS_APP} />
      <UpdatePrompt appName={WORKOUTS_APP.name} />
    </IconContext.Provider>
  );
}
