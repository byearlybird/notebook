import { Err, isRecord } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { RecipeContent } from "./recipe";
import { parseSchemaOrgRecipe } from "./schema-org-recipe";

// The ai Worker, as the notebook's extract-client.ts finds it (docs/decisions/ai-worker.md)
const AI_URL =
  import.meta.env.VITE_AI_URL ??
  (import.meta.env.DEV ? "http://localhost:8787/" : "https://ai.byearlybird.com/");

const IMPORT_URL = new URL("import", AI_URL);

/**
 * The recipe on a web page, which the ai Worker fetches for its JSON-LD; the
 * error is a sentence to show. The request is deliberately bare: without
 * credentials, the browser attaches neither cookies nor auth.
 */
export async function importFromPage(
  pageUrl: string,
  signal: AbortSignal,
): Promise<Result<RecipeContent, string>> {
  let response: Response;
  let body: string;
  try {
    response = await fetch(IMPORT_URL, {
      method: "POST",
      credentials: "omit",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: pageUrl }),
    });
    body = await response.text();
  } catch {
    return Err("Couldn't reach the import service. Are you online?");
  }
  if (!response.ok) return Err(errorOf(body) ?? `Couldn't import that page (${response.status})`);
  const recipe = parseSchemaOrgRecipe(body);
  return recipe.ok ? recipe : Err("Couldn't find a recipe on that page.");
}

/** The `error` the Worker sends with a failure, if the body is one. */
function errorOf(body: string): string | null {
  try {
    const value: unknown = JSON.parse(body);
    return isRecord(value) && typeof value.error === "string" ? value.error : null;
  } catch {
    return null;
  }
}
