import { CalendarCheckIcon, HouseSimpleIcon, ListChecksIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { SettingsIcon } from "../settings/settings-icon.tsx";

export type Tab = "home" | "tasks" | "habits" | "settings";

export type TabItem = { tab: Tab; label: string; icon: ReactNode };

/** The tabs for the notebook's own views: the tab bar on a phone, the sidebar's nav on a wide screen. */
export const VIEW_TABS: readonly TabItem[] = [
  { tab: "home", label: "Home", icon: <HouseSimpleIcon /> },
  { tab: "tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { tab: "habits", label: "Habits", icon: <CalendarCheckIcon /> },
];

/** Last in the tab bar; on a wide screen, pinned to the foot of the sidebar. */
export const SETTINGS_TAB: TabItem = { tab: "settings", label: "Settings", icon: <SettingsIcon /> };
