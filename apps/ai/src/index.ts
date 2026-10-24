import { describeParseError, Err, Ok } from "@studio/utils";
import type { Result } from "@studio/utils";
import { allowedOrigin } from "./origin";
import { kindsFor, outputSchema, parseExtractRequest, systemPrompt } from "./extract";
import { jsonLdBlocks, parseImportRequest } from "./import";
import { parseRecapRequest, RECAP_PROMPT, RECAP_SCHEMA } from "./recap";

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
 * Asks the model for the text's tasks and moods, and its key points when it's
 * long. The reply comes back in the OpenAI
 * chat format, with the JSON as a string in the first choice's message. The
 * client parses its shape, so this only unwraps it.
 */
async function extractEntries(ai: Ai, text: string): Promise<unknown> {
  const kinds = kindsFor(text);
  const result = await ai.run(MODEL, {
    messages: [
      { role: "system", content: systemPrompt(kinds) },
      { role: "user", content: text },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "extract", schema: outputSchema(kinds) },
    },
    // Thinking is on by default and bills its tokens as output; sorting doesn't need it
    chat_template_kwargs: { enable_thinking: false },
    // At the default temperature the same note came back whole, cut short, with a topic
    // repeated, or looping until max_tokens. Sorting wants the likeliest reading, not variety.
    temperature: 0.2,
    // A long note's reply, key points included, runs to well over a thousand tokens, and a
    // cut-off reply is useless. Only the tokens used are billed.
    max_tokens: 3072,
  });
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return JSON.parse(content);
}

async function recapWeek(ai: Ai, text: string): Promise<unknown> {
  const result = await ai.run(MODEL, {
    messages: [
      { role: "system", content: RECAP_PROMPT },
      { role: "user", content: text },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "recap", schema: RECAP_SCHEMA },
    },
    chat_template_kwargs: { enable_thinking: false },
    // Low for the same reason as extraction: a recap should say what the week held, not riff on it.
    temperature: 0.3,
    // A 70-word paragraph is about a hundred tokens; this leaves room without letting a loop run long.
    max_tokens: 512,
  });
  const choice = result.choices[0];
  if (choice?.finish_reason === "length") throw new Error("The reply ran past max_tokens");
  const content = choice?.message.content;
  if (typeof content !== "string") throw new Error("The reply had no content");
  return JSON.parse(content);
}

const PAGE_TIMEOUT_MS = 10_000;

/** Bounds what one anonymous request can make the Worker download. */
const MAX_PAGE_BYTES = 5_000_000;

/**
 * The JSON-LD blocks of the page at `url`, or why it couldn't be read, as a
 * sentence for Meals to show. Only the blocks go back, never the page, so the
 * route is no general proxy (docs/decisions/ai-worker.md).
 */
async function fetchJsonLd(url: URL): Promise<Result<unknown[], string>> {
  let page: Response;
  try {
    page = await fetch(url, {
      headers: {
        Accept: "text/html",
        // Some sites refuse requests without a browser-like agent
        "User-Agent":
          "Mozilla/5.0 (compatible; Meals by Early Bird; +https://meals.byearlybird.com)",
      },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
  } catch {
    return Err("Couldn't reach that page");
  }
  if (!page.ok) return discard(page, `That page didn't load (${page.status})`);
  if (!page.headers.get("Content-Type")?.includes("text/html")) {
    return discard(page, "That link isn't a web page");
  }
  const html = await readCapped(page);
  return html.ok ? Ok(jsonLdBlocks(html.value)) : html;
}

/** Closes a page's connection without reading it, with why it went unread. */
async function discard(page: Response, error: string): Promise<Result<never, string>> {
  await page.body?.cancel();
  return Err(error);
}

/**
 * A page's text, read only up to MAX_PAGE_BYTES. Counted as it streams, since
 * a streamed page has no Content-Length to check first.
 */
async function readCapped(page: Response): Promise<Result<string, string>> {
  if (page.body === null) return Ok("");
  const reader = page.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      // The fetch's timeout also aborts the body, and a connection can drop mid-page
      return Err("That page didn't finish loading");
    }
    if (chunk.done) return Ok(text + decoder.decode());
    bytes += chunk.value.byteLength;
    if (bytes > MAX_PAGE_BYTES) {
      await reader.cancel();
      return Err("That page is too large");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
}

/** Reads the JSON-LD off the page the body names. */
async function handleImport(body: unknown, headers: HeadersInit): Promise<Response> {
  const url = parseImportRequest(body);
  if (!url.ok) {
    return Response.json({ error: describeParseError(url.error) }, { status: 400, headers });
  }
  const blocks = await fetchJsonLd(url.value);
  if (!blocks.ok) return Response.json({ error: blocks.error }, { status: 502, headers });
  return Response.json(blocks.value, { headers });
}

/** Sorts the body's text into tasks and moods, and key points when it's long. */
async function handleExtract(ai: Ai, body: unknown, headers: HeadersInit): Promise<Response> {
  const text = parseExtractRequest(body);
  if (!text.ok) {
    return Response.json({ error: describeParseError(text.error) }, { status: 400, headers });
  }

  // The text is never logged: a model failure goes back to the sender, and nowhere else.
  // Workers AI rejects a reply it can't fit to the schema with an error, which lands here too.
  let entries: unknown;
  try {
    entries = await extractEntries(ai, text.value);
  } catch (failure) {
    const detail = failure instanceof Error ? failure.message : String(failure);
    return Response.json(
      { error: "Couldn't pull anything out of the text", detail: detail.slice(0, 500) },
      { status: 502, headers },
    );
  }
  return Response.json(entries, { headers });
}

/** Writes a recap of the week the body's outline holds. */
async function handleRecap(ai: Ai, body: unknown, headers: HeadersInit): Promise<Response> {
  const text = parseRecapRequest(body);
  if (!text.ok) {
    return Response.json({ error: describeParseError(text.error) }, { status: 400, headers });
  }

  // As with extraction, the text is never logged.
  let recap: unknown;
  try {
    recap = await recapWeek(ai, text.value);
  } catch (failure) {
    const detail = failure instanceof Error ? failure.message : String(failure);
    return Response.json(
      { error: "Couldn't write a recap of that week", detail: detail.slice(0, 500) },
      { status: 502, headers },
    );
  }
  return Response.json(recap, { headers });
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
    if (path === "/import") return handleImport(body, headers);
    if (path === "/extract") return handleExtract(env.AI, body, headers);
    if (path === "/recap") return handleRecap(env.AI, body, headers);
    return Response.json({ error: "Not found" }, { status: 404, headers });
  },
} satisfies ExportedHandler<Env>;
