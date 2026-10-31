import { createFileRoute } from "@tanstack/react-router";
import { TaskListPage } from "../../lists/task-list-page";

export const Route = createFileRoute("/_app/all")({
  component: () => <TaskListPage list={{ kind: "all" }} />,
});
