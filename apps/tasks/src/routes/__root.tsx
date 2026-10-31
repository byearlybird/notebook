import { SaveFailedDialog, UpdatePrompt, WelcomeDialog } from "@studio/app";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { TASKS_APP } from "../db";

/*
 * History mirrors the screen hierarchy, so iOS's edge swipe and the back
 * buttons agree: lists → a list's tasks → a task.
 */

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <Outlet />
      <WelcomeDialog app={TASKS_APP} />
      <UpdatePrompt app={TASKS_APP} />
      <SaveFailedDialog />
    </>
  );
}
