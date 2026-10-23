/**
 * The ai Worker (apps/ai), on its own origin: it has no account database and
 * keeps no logs, so a request to it can't be tied to anyone. `pnpm dev:ai`
 * serves it on 8787. The preview workflow sets VITE_AI_URL so a PR's notebook
 * Preview calls the ai Preview from the same PR rather than production.
 */
export const AI_URL =
  import.meta.env.VITE_AI_URL ??
  (import.meta.env.DEV ? "http://localhost:8787/" : "https://ai.byearlybird.com/");
