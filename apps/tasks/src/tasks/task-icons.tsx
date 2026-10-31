import {
  CellSignalHighIcon,
  CellSignalLowIcon,
  CellSignalMediumIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  CircleHalfIcon,
  CircleIcon,
  MinusIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { absurd } from "@studio/utils";
import { cx } from "class-variance-authority";
import type { Priority, Status } from "./task";

/** A status's mark, coloured by how far along it is. Decoration: the label beside it says the same. */
export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const [StatusMark, colour] = statusMark(status);
  return <StatusMark aria-hidden className={cx("size-5 shrink-0", className, colour)} />;
}

function statusMark(status: Status): [Icon, string] {
  switch (status) {
    case "backlog":
      return [CircleDashedIcon, "text-text-muted"];
    case "todo":
      return [CircleIcon, "text-text"];
    case "in-progress":
      return [CircleHalfIcon, "text-accent"];
    case "done":
      return [CheckCircleIcon, "text-success"];
    case "canceled":
      return [XCircleIcon, "text-text-disabled"];
    default:
      return absurd(status);
  }
}

/** A priority's mark: bars for low to high, a warning for urgent. Decoration, as `StatusIcon`. */
export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const [PriorityMark, colour] = priorityMark(priority);
  return (
    <PriorityMark
      aria-hidden
      weight={priority === "urgent" ? "fill" : "regular"}
      className={cx("size-4 shrink-0", className, colour)}
    />
  );
}

function priorityMark(priority: Priority): [Icon, string] {
  switch (priority) {
    case "urgent":
      return [WarningIcon, "text-danger"];
    case "high":
      return [CellSignalHighIcon, ""];
    case "medium":
      return [CellSignalMediumIcon, ""];
    case "low":
      return [CellSignalLowIcon, ""];
    case "none":
      return [MinusIcon, "text-text-muted"];
    default:
      return absurd(priority);
  }
}
