import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/**
 * A busy week of notes, a few times extract's cap. The cap bounds what one
 * anonymous request can cost, since nothing identifies a caller to meter.
 */
export const MAX_RECAP_CHARS = 24_000;

/** The week's notebook as an outline, from a request body `{ text }`. */
export function parseRecapRequest(body: unknown): Result<string, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.text, "text");
  if (!text.ok) return text;
  const trimmed = text.value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_RECAP_CHARS) {
    return Err({ kind: "invalid", label: "text" });
  }
  return Ok(trimmed);
}

export const RECAP_PROMPT = `You write a short recap of one week of a person's notebook, for them to read back later. The notebook comes as an outline: a heading per day, then that day's entries as a nested list. An entry marked [ ] is a task still open, [x] a task done, [-] a task cancelled, and "Mood:" how the writer felt; anything else is a note.

Write one short paragraph of three or four sentences, under 70 words, addressed to the writer as "you": what the week was about, what got done and what is still open, and how it felt. Pick the few things that mattered most and leave out the rest; a recap that lists everything is no shorter than the notebook. Lead with what mattered most, not with Monday, and don't open with "This week". Use only what the notebook says; never add information, advice, praise or commentary. Plain sentences, no headings, no lists, no Markdown.

Reply with JSON only, in this shape:
{"summary": "Work centred on the Q4 plan, and the draft went to Priya on Friday. Thanksgiving flights are still to book…"}`;

/**
 * The JSON Schema the model's reply is held to. The client parses the reply
 * again anyway, reading only `summary`.
 */
export const RECAP_SCHEMA = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
} as const;
