import { orThrow } from "@studio/utils";
import { AI_URL } from "../ai-service.ts";
import { parseRecapResponse } from "./recap-schema.ts";

const RECAP_URL = new URL("recap", AI_URL);

/** How the request can fail, for the recap slot to explain. */
export class RecapRequestError extends Error {
  override name = "RecapRequestError";
}

/**
 * Sends a week's outline for a summary, bare as extraction's request is: no
 * credentials and no header beyond the content type. A reply that isn't the
 * expected shape is a bug in the service, not bad input, so it throws.
 */
export async function requestRecap(outline: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(RECAP_URL, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: outline }),
    });
  } catch {
    throw new RecapRequestError("Couldn't reach the ai service. Are you online?");
  }
  if (!response.ok) {
    throw new RecapRequestError(
      response.status === 400
        ? "That week has too much written to recap in one go."
        : "The ai service couldn't recap that week. Try again in a moment.",
    );
  }
  return orThrow(parseRecapResponse(await response.json()), "Recap response");
}
