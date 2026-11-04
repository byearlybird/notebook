import { CircleCheckSolidIcon } from "@studio/ui";
import { CircleIcon, CircleMinusIcon } from "lucide-react";
import { getCompletion } from "./completion";
import { absurd } from "@studio/utils";

type Props = {
  done: number;
  total: number;
};

/** An empty circle when nothing is done, a line through it when some is, a check when all is */
export function CompletionIcon({ done, total }: Props) {
  const completion = getCompletion(done, total);
  switch (completion) {
    case "complete":
      return <CircleCheckSolidIcon className="text-accent" aria-label="Complete" />;
    case "partial":
      return <CircleMinusIcon className="text-accent" aria-label="In progress" />;
    case "none":
      return <CircleIcon className="text-text-muted" aria-label="Not started" />;
    default:
      return absurd(completion);
  }
}
