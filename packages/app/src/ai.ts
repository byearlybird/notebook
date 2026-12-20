import { Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";

/** The page's own origin hands this path to the api Worker (apps/api/src/ai), which logs nothing. */
const AI_PATH = "/api/ai/";

type AiReply = { readonly ok: boolean; readonly status: number; readonly body: string };

/** No credentials, so the session cookie stays behind: these routes don't need to know who asks. */
export async function postToAi(
  route: "recap" | "icon",
  body: object,
  signal?: AbortSignal,
): Promise<Result<AiReply, string>> {
  try {
    const response = await fetch(`${AI_PATH}${route}`, {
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
