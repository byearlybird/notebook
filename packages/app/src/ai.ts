import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";

/**
 * On its own origin, with no account database and no logs, so a request to it can't be tied to
 * anyone (docs/adr/0007-anonymous-stateless-ai-worker.md).
 */
const AI_URL = import.meta.env.DEV ? "http://localhost:8787/" : "https://ai.byearlybird.com/";

type AiReply = { readonly ok: boolean; readonly status: number; readonly body: string };

/**
 * Deliberately bare: no credentials, so the browser attaches neither cookies nor auth, and no
 * header beyond the content type.
 */
export async function postToAi(
  route: "recap" | "icon",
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
