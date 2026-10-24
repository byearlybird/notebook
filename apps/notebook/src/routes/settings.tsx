import { createFileRoute } from "@tanstack/react-router";
import { SettingsView } from "../settings/settings-view";

export const Route = createFileRoute("/settings")({
  component: SettingsView,
});
