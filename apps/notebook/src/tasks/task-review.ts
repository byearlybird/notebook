import { canMove } from "./task-queries";
import type { ListedTask, TaskEntry } from "./task-queries";

export type ReviewOutcome = "moved" | "closed" | "skipped";

/**
 * The tasks under review are fixed when it starts, so a task leaving Past as it's moved or
 * closed doesn't shift the ones still to come. The next task is the one at `outcomes.length`.
 */
export type TaskReview = { queue: readonly ListedTask[]; outcomes: readonly ReviewOutcome[] };

export type ReviewTally = Record<ReviewOutcome, number>;

/** Takes Past as the page lists it, newest day first, and leaves out what's already done. */
export function startReview(past: readonly ListedTask[]): TaskReview {
  return { queue: past.filter(({ task }) => task.status === "incomplete"), outcomes: [] };
}

export function currentTask(review: TaskReview): ListedTask | null {
  return review.queue[review.outcomes.length] ?? null;
}

export function recordOutcome(review: TaskReview, outcome: ReviewOutcome): TaskReview {
  if (currentTask(review) === null) return review;
  return { ...review, outcomes: [...review.outcomes, outcome] };
}

/** Ends the review by moving every task left that can move; the rest count as skipped. */
export function moveTheRest(review: TaskReview): { review: TaskReview; moving: TaskEntry[] } {
  const rest = review.queue.slice(review.outcomes.length).map(({ task }) => task);
  return {
    review: {
      ...review,
      outcomes: [...review.outcomes, ...rest.map((task) => (canMove(task) ? "moved" : "skipped"))],
    },
    moving: rest.filter(canMove),
  };
}

export function tallyReview(review: TaskReview): ReviewTally {
  const tally: ReviewTally = { moved: 0, closed: 0, skipped: 0 };
  for (const outcome of review.outcomes) tally[outcome] += 1;
  return tally;
}
