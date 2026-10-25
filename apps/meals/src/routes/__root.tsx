import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { MEALS_APP } from "../db";

/*
 * History mirrors the screen hierarchy, so iOS's edge swipe and the back
 * buttons agree: list → recipe → edit or cook.
 */

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <Outlet />
      <WelcomeDialog app={MEALS_APP} />
      <UpdatePrompt app={MEALS_APP} />
      <SaveFailedDialog />
    </>
  );
}
