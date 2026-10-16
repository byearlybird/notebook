import { getCompletion } from "$lib/utils/completion";
import { absurd } from "@studio/utils";
import { CheckCircleIcon, CircleIcon, MinusCircleIcon } from "@phosphor-icons/react";

type Props = {
  done: number;
  total: number;
};

/** An empty circle when nothing is done, a line through it when some is, a check when all is */
export function CompletionIcon({ done, total }: Props) {
  const completion = getCompletion(done, total);
  switch (completion) {
    case "complete":
      return <CheckCircleIcon weight="fill" className="text-accent" aria-label="Complete" />;
    case "partial":
      return <MinusCircleIcon className="text-accent" aria-label="In progress" />;
    case "none":
      return <CircleIcon className="text-text-muted" aria-label="Not started" />;
    default:
      return absurd(completion);
  }
}
