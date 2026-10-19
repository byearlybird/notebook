import { describeParseError } from "@studio/utils";
import { allowedOrigin } from "./origin.ts";
import { OUTPUT_SCHEMA, parseExtractRequest, SYSTEM_PROMPT } from "./extract.ts";

/**
 * Supports JSON mode, which holds the reply to the output schema. Chosen over
 * Llama 3.3 70B for cost: about a fifth of the price per request.
 */
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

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

/**
 * Asks the model for the text's tasks and moods. The reply comes back in the OpenAI
 * chat format, with the JSON as a string in the first choice's message. The
 * client parses its shape, so this only unwraps it.
 */
async function extractEntries(ai: Ai, text: string): Promise<unknown> {
  const result = await ai.run(MODEL, {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: text },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "extract", schema: OUTPUT_SCHEMA },
    },
    // Thinking is on by default and bills its tokens as output; sorting doesn't need it
    chat_template_kwargs: { enable_thinking: false },
    // At the default temperature the same note came back whole, cut short, with a topic
    // repeated, or looping until max_tokens. Sorting wants the likeliest reading, not variety.
    temperature: 0.2,
    // A long note's reply runs to well over a thousand tokens, and a cut-off reply is useless
    max_tokens: 2048,
  });
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return JSON.parse(content);
}

export default {
  async fetch(request, env) {
    const requestOrigin = request.headers.get("Origin");
    const origin = allowedOrigin(requestOrigin);
    // CORS only hides the reply: a page elsewhere can still send a simple request with no
    // preflight. Refusing it here keeps other sites from spending the model on their visitors.
    if (requestOrigin !== null && origin === null) {
      return Response.json({ error: "Origin not allowed" }, { status: 403 });
    }
    const headers = origin ? corsHeaders(origin) : {};

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    // One path per feature; extraction is the only one so far
    if (request.method !== "POST" || new URL(request.url).pathname !== "/extract") {
      return Response.json({ error: "Not found" }, { status: 404, headers });
    }

    const body: unknown = await request.json().catch(() => null);
    const text = parseExtractRequest(body);
    if (!text.ok) {
      return Response.json({ error: describeParseError(text.error) }, { status: 400, headers });
    }

    // The text is never logged: a model failure goes back to the sender, and nowhere else.
    // Workers AI rejects a reply it can't fit to the schema with an error, which lands here too.
    let entries: unknown;
    try {
      entries = await extractEntries(env.AI, text.value);
    } catch (failure) {
      const detail = failure instanceof Error ? failure.message : String(failure);
      return Response.json(
        { error: "Couldn't pull anything out of the text", detail: detail.slice(0, 500) },
        { status: 502, headers },
      );
    }
    return Response.json(entries, { headers });
  },
} satisfies ExportedHandler<Env>;
