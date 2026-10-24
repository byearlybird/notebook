import { orThrow } from "@studio/utils";
import { AI_URL } from "../ai-service";
import { parseExtractResponse } from "./extract-schema";
import type { ExtractedItem } from "./extract-schema";

const EXTRACT_URL = new URL("extract", AI_URL);

/** How the request can fail, for the sparkle's label to explain. */
export class ExtractRequestError extends Error {
  override name = "ExtractRequestError";
}

/**
 * Sends the text for its key points, tasks and moods to be pulled out.
 *
 * The request is deliberately bare: no credentials, so the browser attaches
 * neither cookies nor auth, and no header beyond the content type. A reply
 * that isn't the expected shape is a bug in the service, not bad input, so it
 * throws.
 */
export async function requestExtraction(text: string): Promise<ExtractedItem[]> {
  let response: Response;
  try {
    response = await fetch(EXTRACT_URL, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    throw new ExtractRequestError("Couldn't reach the ai service. Are you online?");
  }
  if (!response.ok) {
    throw new ExtractRequestError(
      response.status === 400
        ? "That text couldn't be sent: it may be too long."
        : "The ai service couldn't read that text. Try again in a moment.",
    );
  }
  return orThrow(parseExtractResponse(await response.json()), "Extract response");
}
