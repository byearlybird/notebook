import { createFileRoute } from "@tanstack/react-router";
import { TaskListPage } from "../../lists/task-list-page";

export const Route = createFileRoute("/_app/inbox")({
  component: () => <TaskListPage list={{ kind: "inbox" }} />,
});
