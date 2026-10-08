type Completion = "none" | "partial" | "complete";

/** How far through its sets something is; with no sets at all, nothing is done */
function getCompletion(done: number, total: number): Completion {
  if (total === 0 || done === 0) return "none";
  return done >= total ? "complete" : "partial";
}

/** e.g. "2 of 3 sets" */
function formatSetProgress(done: number, total: number) {
  return `${done} of ${total} ${total === 1 ? "set" : "sets"}`;
}

export { formatSetProgress, getCompletion };
