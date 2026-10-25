import { postToAi } from "@studio/app/ai";
import { orThrow, parseJSON } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/** How a request to the ai Worker failed, as a sentence for the caller to show. */
export class AiRequestError extends Error {
  override name = "AiRequestError";
}

/**
 * Sends text to one of the ai Worker's routes and parses the reply. The Worker
 * refuses text it can't take with a 400, which `refused` explains; `failed`
 * explains any other failure. A reply that isn't the expected shape is a bug
 * in the service, not bad input, so it throws a TypeError instead.
 */
export async function requestFromAi<T>(
  route: "extract" | "recap",
  text: string,
  parseResponse: (value: unknown) => Result<T, ParseError>,
  { refused, failed }: { refused: string; failed: string },
): Promise<T> {
  const reply = await postToAi(route, { text });
  if (!reply.ok) throw new AiRequestError(reply.error);
  const { ok, status, body } = reply.value;
  if (!ok) throw new AiRequestError(status === 400 ? refused : failed);
  const json = parseJSON(body, `${route} response`);
  return orThrow(json.ok ? parseResponse(json.value) : json, `${route} response`);
}
