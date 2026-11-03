import { describeParseError, Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { allowedOrigin } from "./origin";
import { isCalendar } from "./calendar";
import { kindsFor, MAX_TEXT_CHARS, outputSchema, systemPrompt } from "./extract";
import { jsonLdBlocks } from "./import";
import { MAX_RECAP_CHARS, RECAP_PROMPT, RECAP_SCHEMA } from "./recap";
import { parseTextRequest } from "./text-request";
import { readCapped } from "./read-capped";
import { parseUrlRequest } from "./url-request";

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

type ModelAsk = {
  system: string;
  text: string;
  /** JSON mode holds the reply to this schema, named for the model. */
  schemaName: string;
  schema: Record<string, unknown>;
  temperature: number;
  /** A cut-off reply is useless, so this must fit the longest reply wanted. Only the tokens used are billed. */
  maxTokens: number;
};

/** The one call to the model (docs/decisions/ai-worker.md), so the provider can change here. */
async function askModel(
  ai: Ai,
  { system, text, schemaName, schema, temperature, maxTokens }: ModelAsk,
): Promise<unknown> {
  const result = await ai.run(MODEL, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: { name: schemaName, schema } },
    // Thinking is on by default and bills its tokens as output; sorting and recapping don't need it
    chat_template_kwargs: { enable_thinking: false },
    temperature,
    max_tokens: maxTokens,
  });
  return replyJSON(result);
}

/**
 * Asks the model for the text's tasks and moods, and its key points when it's
 * long.
 */
function extractEntries(ai: Ai, text: string): Promise<unknown> {
  const kinds = kindsFor(text);
  return askModel(ai, {
    system: systemPrompt(kinds),
    text,
    schemaName: "extract",
    schema: outputSchema(kinds),
    // At the default temperature the same note came back whole, cut short, with a topic
    // repeated, or looping until max_tokens. Sorting wants the likeliest reading, not variety.
    temperature: 0.2,
    // A long note's reply, key points included, runs to well over a thousand tokens.
    maxTokens: 3072,
  });
}

function recapWeek(ai: Ai, text: string): Promise<unknown> {
  return askModel(ai, {
    system: RECAP_PROMPT,
    text,
    schemaName: "recap",
    schema: RECAP_SCHEMA,
    // Low for the same reason as extraction: a recap should say what the week held, not riff on it.
    temperature: 0.3,
    // A 70-word paragraph is about a hundred tokens; this leaves room without letting a loop run long.
    maxTokens: 512,
  });
}

const FETCH_TIMEOUT_MS = 10_000;

/** Bounds what one anonymous request can make the Worker download. */
const MAX_PAGE_BYTES = 5_000_000;
/** Larger, since a feed carries every event the calendar has kept: years of them for a busy one. */
const MAX_CALENDAR_BYTES = 10_000_000;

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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return Err("Couldn't reach that page");
  }
  if (!page.ok) return discard(page, `That page didn't load (${page.status})`);
  if (!page.headers.get("Content-Type")?.includes("text/html")) {
    return discard(page, "That link isn't a web page");
  }
  const html = await readCapped(page, { maxBytes: MAX_PAGE_BYTES, noun: "page" });
  return html.ok ? Ok(jsonLdBlocks(html.value)) : html;
}

/** Closes a page's connection without reading it, with why it went unread. */
async function discard(page: Response, error: string): Promise<Result<never, string>> {
  await page.body?.cancel();
  return Err(error);
}

/** Reads the JSON-LD off the page the body names. */
async function handleImport(body: unknown, headers: HeadersInit): Promise<Response> {
  const url = parseUrlRequest(body);
  if (!url.ok) {
    return Response.json({ error: describeParseError(url.error) }, { status: 400, headers });
  }
  const blocks = await fetchJsonLd(url.value);
  if (!blocks.ok) return Response.json({ error: blocks.error }, { status: 502, headers });
  return Response.json(blocks.value, { headers });
}

/**
 * The iCalendar file at `url`, or why it couldn't be read, as a sentence for
 * the notebook to show. The link is a secret, so it is never logged.
 */
async function fetchCalendar(url: URL): Promise<Result<string, string>> {
  let feed: Response;
  try {
    feed = await fetch(url, {
      headers: { Accept: "text/calendar" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return Err("Couldn't reach that calendar");
  }
  if (!feed.ok) return discard(feed, `That calendar didn't load (${feed.status})`);
  return readCapped(feed, {
    maxBytes: MAX_CALENDAR_BYTES,
    noun: "calendar",
    accepts: { test: isCalendar, error: "That link isn't a calendar" },
  });
}

/** Fetches the calendar the body links to and passes it back unchanged, for the notebook to read. */
async function handleCalendar(body: unknown, headers: HeadersInit): Promise<Response> {
  const url = parseUrlRequest(body);
  if (!url.ok) {
    return Response.json({ error: describeParseError(url.error) }, { status: 400, headers });
  }
  const calendar = await fetchCalendar(url.value);
  if (!calendar.ok) return Response.json({ error: calendar.error }, { status: 502, headers });
  const replyHeaders = new Headers(headers);
  replyHeaders.set("Content-Type", "text/calendar; charset=utf-8");
  return new Response(calendar.value, { headers: replyHeaders });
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
    if (path === "/import") return handleImport(body, headers);
    if (path === "/calendar") return handleCalendar(body, headers);
    // Sorts the text into tasks and moods, and key points when it's long.
    if (path === "/extract") {
      return handleModel(
        parseTextRequest(body, MAX_TEXT_CHARS),
        (text) => extractEntries(env.AI, text),
        "Couldn't pull anything out of the text",
        headers,
      );
    }
    // Writes a recap of the week the outline holds.
    if (path === "/recap") {
      return handleModel(
        parseTextRequest(body, MAX_RECAP_CHARS),
        (text) => recapWeek(env.AI, text),
        "Couldn't write a recap of that week",
        headers,
      );
    }
    return Response.json({ error: "Not found" }, { status: 404, headers });
  },
} satisfies ExportedHandler<Env>;
