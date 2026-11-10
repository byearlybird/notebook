import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";

/**
 * The ai Worker (apps/ai), on its own origin: it has no account database and
 * keeps no logs, so a request to it can't be tied to anyone
 * (docs/decisions/ai-worker.md). `pnpm dev:ai` serves it on 8787. The preview
 * workflow sets VITE_AI_URL so a PR's app Preview calls the ai Preview from the
 * same PR rather than production.
 */
const AI_URL =
  import.meta.env.VITE_AI_URL ??
  (import.meta.env.DEV ? "http://localhost:8787/" : "https://ai.byearlybird.com/");

/** The Worker's answer, read in full: `ok` for a 2xx, else `body` is `{ error }` saying why. */
export type AiReply = { readonly ok: boolean; readonly status: number; readonly body: string };

/**
 * Posts `body` as JSON to one of the Worker's routes. The request is
 * deliberately bare: no credentials, so the browser attaches neither cookies
 * nor auth, and no header beyond the content type. The error is a sentence to
 * show when no answer came back.
 */
export async function postToAi(
  route:
    | "extract"
    | "recap"
    | "icon"
    | "import"
    | "calendar"
    | "simplefin/claim"
    | "simplefin/accounts",
  body: object,
  signal?: AbortSignal,
): Promise<Result<AiReply, string>> {
  try {
    const response = await fetch(new URL(route, AI_URL), {
      method: "POST",
      credentials: "omit",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return Ok({ ok: response.ok, status: response.status, body: await response.text() });
  } catch {
    return Err("Couldn't reach the ai service. Are you online?");
  }
}
