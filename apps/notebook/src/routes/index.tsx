import { localDayFromKey } from "@studio/utils";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { DailyNotesView } from "../home/daily-notes-view";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The `localDayKey` another tab opened Home at; without it Home opens at today. */
    openDayKey?: string;
  }
}

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const openDayKey = useLocation({ select: (location) => location.state.openDayKey });
  const [initialDate] = useState(() => (openDayKey ? localDayFromKey(openDayKey) : new Date()));
  return <DailyNotesView initialDate={initialDate} />;
}
