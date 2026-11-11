import { localDayFromKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { DailyNotesView } from "../home/daily-notes-view";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The day another tab opened Home at; without it Home opens at today. */
    openDayKey?: DayKey;
  }
}

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const openDayKey = useLocation({ select: (location) => location.state.openDayKey });
  // Each navigation's own key, so opening a day while Home is on screen starts Home over at it.
  const navigationKey = useLocation({ select: (location) => location.state.__TSR_key });
  return <HomeAt key={openDayKey ? navigationKey : "today"} openDayKey={openDayKey} />;
}

function HomeAt({ openDayKey }: { openDayKey: DayKey | undefined }) {
  const [initialDate] = useState(() => (openDayKey ? localDayFromKey(openDayKey) : new Date()));
  return <DailyNotesView initialDate={initialDate} />;
}
