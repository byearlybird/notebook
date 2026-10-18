import { WelcomeDialog } from "$lib/components/account/account-panel";
import { ConfirmHost } from "$lib/components/shared/confirm-host";
import { IconContext } from "@phosphor-icons/react";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { UpdatePrompt } from "../update-prompt";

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
      <WelcomeDialog />
      <UpdatePrompt />
    </IconContext.Provider>
  );
}
