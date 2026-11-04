import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleIcon,
  CircleXIcon,
  MinusIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
} from "lucide-react";
import { CircleHalfIcon, TriangleAlertSolidIcon } from "@studio/ui";
import type { LucideIcon } from "lucide-react";
import { absurd } from "@studio/utils";
import { cx } from "class-variance-authority";
import type { Priority, Status } from "./task";

/** A status's mark, coloured by how far along it is. Decoration: the label beside it says the same. */
export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const [StatusMark, colour] = statusMark(status);
  return <StatusMark aria-hidden className={cx("size-5 shrink-0", className, colour)} />;
}

function statusMark(status: Status): [LucideIcon, string] {
  switch (status) {
    case "backlog":
      return [CircleDashedIcon, "text-text-muted"];
    case "todo":
      return [CircleIcon, "text-text"];
    case "in-progress":
      return [CircleHalfIcon, "text-accent"];
    case "done":
      return [CircleCheckIcon, "text-success"];
    case "canceled":
      return [CircleXIcon, "text-text-disabled"];
    default:
      return absurd(status);
  }
}

/** A priority's mark: bars for low to high, a warning for urgent. Decoration, as `StatusIcon`. */
export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const [PriorityMark, colour] = priorityMark(priority);
  return <PriorityMark aria-hidden className={cx("size-4 shrink-0", className, colour)} />;
}

function priorityMark(priority: Priority): [LucideIcon, string] {
  switch (priority) {
    case "urgent":
      return [TriangleAlertSolidIcon, "text-danger"];
    case "high":
      return [SignalHighIcon, ""];
    case "medium":
      return [SignalMediumIcon, ""];
    case "low":
      return [SignalLowIcon, ""];
    case "none":
      return [MinusIcon, "text-text-muted"];
    default:
      return absurd(priority);
  }
}
