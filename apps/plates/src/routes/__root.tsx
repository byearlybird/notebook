import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { PLATES_APP } from "../db";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <div className="h-full">
        <Outlet />
      </div>
      <WelcomeDialog app={PLATES_APP} />
      <UpdatePrompt app={PLATES_APP} />
      <SaveFailedDialog />
    </>
  );
}
