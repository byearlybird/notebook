import { invalid } from "../route";
import type { Route } from "../route";
import { MAX_MEAL_NAME_CHARS, MEAL_ICON_QUESTION } from "./meal-icon";
import { MAX_RECAP_CHARS, RECAP_PROMPT, RECAP_SCHEMA } from "./recap";
import { parseTextRequest } from "./text-request";

/**
 * Supports JSON mode, which holds the reply to the output schema. Chosen for cost: about a fifth of
 * Llama 3.3 70B's price per request.
 */
const WRITING_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/**
 * A decision model can answer only with one of the options, so no reply can be off the list, cut
 * short or looping, and its output tokens aren't billed.
 */
const CHOICE_MODEL = "@cf/cloudflare/clef-flash";

type ChatReply = {
  choices: { finish_reason?: string | null; message: { content?: unknown } }[];
};

function replyJSON(result: ChatReply): unknown {
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return JSON.parse(content);
}

async function recapWeek(ai: Ai, text: string): Promise<unknown> {
  const result = await ai.run(WRITING_MODEL, {
    messages: [
      { role: "system", content: RECAP_PROMPT },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: { name: "recap", schema: RECAP_SCHEMA } },
    // Thinking is on by default and bills its tokens as output; recapping doesn't need it
    chat_template_kwargs: { enable_thinking: false },
    // At the default temperature, replies come back cut short, repeated or looping until
    // max_tokens.
    temperature: 0.3,
    // A cut-off reply is useless, so this must fit the longest one wanted; a 70-word paragraph is
    // about a hundred tokens.
    max_tokens: 512,
  });
  return replyJSON(result);
}

async function pickMealIcon(ai: Ai, text: string): Promise<unknown> {
  // The model isn't in worker-configuration.d.ts yet, so this goes through `run`'s untyped overload.
  const result = await ai.run(CHOICE_MODEL, {
    model: "clef-flash",
    state: text,
    questions: { icon: MEAL_ICON_QUESTION },
  });
  const answers = result.answers;
  if (typeof answers !== "object" || answers === null || !("icon" in answers)) {
    throw new Error("The reply had no answer for the icon");
  }
  const answer = answers.icon;
  if (typeof answer !== "object" || answer === null || !("choice" in answer)) {
    throw new Error("The icon's answer had no choice");
  }
  return { icon: answer.choice };
}

type AIContext = { request: Request; ai: Ai };

/** The text is never logged: a model failure goes back to the sender, and nowhere else. */
async function askModel(
  request: Request,
  maxChars: number,
  ask: (text: string) => Promise<unknown>,
  failed: string,
): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  const text = parseTextRequest(body, maxChars);
  if (!text.ok) return invalid(text.error);
  const headers = { "cache-control": "no-store" };
  try {
    return Response.json(await ask(text.value), { headers });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return Response.json({ error: failed, detail: detail.slice(0, 500) }, { status: 502, headers });
  }
}

/**
 * Nothing here reads the session, so anyone who can reach an app's page can ask; the caps on the
 * text bound what one request costs. Serving them as routes refuses cross-site requests, which
 * keeps other sites from spending the models on their visitors.
 */
export const aiRoutes: Record<string, Route<AIContext>> = {
  "ai/recap": {
    POST: ({ request, ai }) =>
      askModel(
        request,
        MAX_RECAP_CHARS,
        (text) => recapWeek(ai, text),
        "Couldn't write a recap of that week",
      ),
  },
  "ai/icon": {
    POST: ({ request, ai }) =>
      askModel(
        request,
        MAX_MEAL_NAME_CHARS,
        (text) => pickMealIcon(ai, text),
        "Couldn't pick an icon for that meal",
      ),
  },
};
