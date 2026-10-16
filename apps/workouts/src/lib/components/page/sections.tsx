import { GearSixIcon, HouseSimpleIcon, StackIcon } from "@phosphor-icons/react";
import { linkOptions } from "@tanstack/react-router";

/**
 * The app's top-level destinations: the tab bar on phones, the sidebar on desktop.
 * `layoutRouteId` is the route every screen of the section renders inside, so a
 * pushed screen (a workout under Home, say) still counts as its section.
 */
const sections = linkOptions([
  { to: "/", layoutRouteId: "/_app/_home", label: "Home", icon: <HouseSimpleIcon /> },
  { to: "/library", layoutRouteId: "/_app/_routines", label: "Routines", icon: <StackIcon /> },
  { to: "/settings", layoutRouteId: "/_app/settings", label: "Settings", icon: <GearSixIcon /> },
]);

export { sections };
