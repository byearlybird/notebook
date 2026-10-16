import { ConfirmHost } from "$lib/components/shared/confirm-host";
import { Button } from "@studio/ui";
import { ArrowRightIcon, IconContext } from "@phosphor-icons/react";
import { createRootRoute, Outlet } from "@tanstack/react-router";
import { useState } from "react";
import { UpdatePrompt } from "../update-prompt";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  const [welcomed, setWelcomed] = useState(() => localStorage.getItem("welcomed") === "true");

  return (
    <IconContext.Provider value={{ size: 24, weight: "bold" }}>
      {welcomed ? (
        <div className="h-full animate-fade-in">
          <Outlet />
          <ConfirmHost />
        </div>
      ) : (
        <Welcome
          onStart={() => {
            localStorage.setItem("welcomed", "true");
            setWelcomed(true);
          }}
        />
      )}
      <UpdatePrompt />
    </IconContext.Provider>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex h-full animate-fade-in flex-col px-6 pt-[var(--safe-top)] pb-[calc(var(--safe-bottom)+1rem)]">
      <div className="flex flex-1 flex-col justify-center font-display text-display uppercase">
        <h1 className="text-accent">Workouts</h1>
        <p className="text-text-muted">by Early Bird</p>
      </div>
      <Button className="w-full" onClick={onStart}>
        Get started
        <ArrowRightIcon />
      </Button>
    </div>
  );
}
