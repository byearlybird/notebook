import { createFileRoute } from "@tanstack/react-router";
import { HabitsView } from "../habits/habits-view";

export const Route = createFileRoute("/habits")({
  component: HabitsView,
});
