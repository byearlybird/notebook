import { postToAi } from "@studio/app/ai";
import { Err, isRecord, parseJSON } from "@studio/utils";
import type { Result } from "@studio/utils";
import type { RecipeContent } from "./recipe";
import { parseSchemaOrgRecipe } from "./schema-org-recipe";

/**
 * The recipe on a web page, which the ai Worker fetches for its JSON-LD; the
 * error is a sentence to show.
 */
export async function importFromPage(
  pageUrl: string,
  signal: AbortSignal,
): Promise<Result<RecipeContent, string>> {
  const reply = await postToAi("import", { url: pageUrl }, signal);
  if (!reply.ok) return reply;
  const { ok, status, body } = reply.value;
  if (!ok) return Err(errorOf(body) ?? `Couldn't import that page (${status})`);
  const recipe = parseSchemaOrgRecipe(body);
  return recipe.ok ? recipe : Err("Couldn't find a recipe on that page.");
}

/** The `error` the Worker sends with a failure, if the body is one. */
function errorOf(body: string): string | null {
  const json = parseJSON(body, "error");
  const value = json.ok ? json.value : null;
  return isRecord(value) && typeof value.error === "string" ? value.error : null;
}
