import { CalendarCheckIcon, HouseSimpleIcon, ListChecksIcon } from "@phosphor-icons/react";
import { linkOptions } from "@tanstack/react-router";
import { SettingsIcon } from "../settings/settings-icon";

/** The tabs for the notebook's own views: the tab bar on a phone, the sidebar's nav on a wide screen. */
export const VIEW_TABS = linkOptions([
  { to: "/", label: "Home", icon: <HouseSimpleIcon /> },
  { to: "/tasks", label: "Tasks", icon: <ListChecksIcon /> },
  { to: "/habits", label: "Habits", icon: <CalendarCheckIcon /> },
]);

/** Last in the tab bar; on a wide screen, pinned to the foot of the sidebar. */
export const SETTINGS_TAB = linkOptions({
  to: "/settings",
  label: "Settings",
  icon: <SettingsIcon />,
});

export type TabItem = (typeof VIEW_TABS)[number] | typeof SETTINGS_TAB;
