import { describeParseError } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { allowedOrigin } from "./origin";
import { MAX_MEAL_NAME_CHARS, MEAL_ICON_QUESTION } from "./meal-icon";
import { MAX_RECAP_CHARS, RECAP_PROMPT, RECAP_SCHEMA } from "./recap";
import { parseTextRequest } from "./text-request";

/**
 * Writes the recaps. Supports JSON mode, which holds the reply to the output
 * schema. Chosen over Llama 3.3 70B for cost: about a fifth of the price per request.
 */
const WRITING_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/**
 * Picks the icons. A decision model: it scores every option of a choice and
 * can answer only with one of them, so no reply can be off the list, cut short
 * or looping, and its output tokens aren't billed.
 */
const CHOICE_MODEL = "@cf/cloudflare/clef-flash";

function corsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    // Nothing identifies a caller, so no cached reply could be the wrong person's; this keeps
    // intermediaries from keeping a copy at all.
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

type ChatReply = {
  choices: { finish_reason?: string | null; message: { content?: unknown } }[];
};

/**
 * The JSON a reply in the OpenAI chat format holds, as a string in the first
 * choice's message. The client parses its shape, so this only unwraps it.
 */
function replyJSON(result: ChatReply): unknown {
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return JSON.parse(content);
}

/** The one call to the writing model (docs/decisions/ai-worker.md), so its provider can change here. */
async function recapWeek(ai: Ai, text: string): Promise<unknown> {
  const result = await ai.run(WRITING_MODEL, {
    messages: [
      { role: "system", content: RECAP_PROMPT },
      { role: "user", content: text },
    ],
    // JSON mode holds the reply to this schema, named for the model.
    response_format: { type: "json_schema", json_schema: { name: "recap", schema: RECAP_SCHEMA } },
    // Thinking is on by default and bills its tokens as output; recapping doesn't need it
    chat_template_kwargs: { enable_thinking: false },
    // At the default temperature, replies came back cut short, repeated or looping until
    // max_tokens. A recap should say what the week held, not riff on it.
    temperature: 0.3,
    // A cut-off reply is useless, so this must fit the longest reply wanted; only the tokens
    // used are billed. A 70-word paragraph is about a hundred tokens; this leaves room
    // without letting a loop run long.
    max_tokens: 512,
  });
  return replyJSON(result);
}

/**
 * Answers `{ icon }`, the shape Plates parses, with the option Clef Flash
 * gives the highest probability.
 */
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

/**
 * Answers with what `ask` gets from the model for the text the body carries.
 * The text is never logged: a model failure goes back to the sender, and
 * nowhere else. Workers AI rejects a reply it can't fit to the schema with an
 * error, which lands here too.
 */
async function handleModel(
  text: Result<string, ParseError>,
  ask: (text: string) => Promise<unknown>,
  failure: string,
  headers: HeadersInit,
): Promise<Response> {
  if (!text.ok) {
    return Response.json({ error: describeParseError(text.error) }, { status: 400, headers });
  }
  let reply: unknown;
  try {
    reply = await ask(text.value);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return Response.json(
      { error: failure, detail: detail.slice(0, 500) },
      { status: 502, headers },
    );
  }
  return Response.json(reply, { headers });
}

export default {
  async fetch(request, env) {
    const requestOrigin = request.headers.get("Origin");
    const origin = allowedOrigin(requestOrigin);
    // CORS only hides the reply: a page elsewhere can still send a simple request with no
    // preflight. Refusing it here keeps other sites from spending the Worker on their visitors.
    if (requestOrigin !== null && origin === null) {
      return Response.json({ error: "Origin not allowed" }, { status: 403 });
    }
    const headers = origin ? corsHeaders(origin) : {};

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") {
      return Response.json({ error: "Not found" }, { status: 404, headers });
    }
    // One path per feature
    const path = new URL(request.url).pathname;
    const body: unknown = await request.json().catch(() => null);
    // Writes a recap of the week the outline holds.
    if (path === "/recap") {
      return handleModel(
        parseTextRequest(body, MAX_RECAP_CHARS),
        (text) => recapWeek(env.AI, text),
        "Couldn't write a recap of that week",
        headers,
      );
    }
    // Picks the icon that suits a meal's name.
    if (path === "/icon") {
      return handleModel(
        parseTextRequest(body, MAX_MEAL_NAME_CHARS),
        (text) => pickMealIcon(env.AI, text),
        "Couldn't pick an icon for that meal",
        headers,
      );
    }
    return Response.json({ error: "Not found" }, { status: 404, headers });
  },
} satisfies ExportedHandler<Env>;
