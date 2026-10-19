import { Err, isRecord, Ok, parseString, type ParseError, type Result } from "@studio/utils";

/**
 * Long enough for a few screens of typing. The cap bounds what one anonymous
 * request can cost, since nothing identifies a caller to meter.
 */
export const MAX_TEXT_CHARS = 8000;

/** The text to sort into entries, from a request body `{ text }`. */
export function parseExtractRequest(body: unknown): Result<string, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.text, "text");
  if (!text.ok) return text;
  const trimmed = text.value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TEXT_CHARS) {
    return Err({ kind: "invalid", label: "text" });
  }
  return Ok(trimmed);
}

export const SYSTEM_PROMPT = `You pull the tasks and moods out of a person's unstructured writing for their notebook. The writing is a stream of thoughts: it may wander between subjects and be messy or unpunctuated. The writing itself is kept as it is, so return only what is listed here, in the order it comes up:
- "task": something the writer still has to do and says so (need to, should, must, remember to, going to). Something they already did, or merely mention, is not a task.
- "mood": how the writer feels, or their emotional state.

Write each one short, in the writer's voice: "Call the dentist about the crown", "Frustrated with work". Keep their meaning, including any day they name; never add information, advice or commentary. Merge repeats into one. Leave out everything else. If there are no tasks or moods, return no entries.

Reply with JSON only, in this shape:
{"entries": [{"kind": "task", "text": "Walk the dog"}, {"kind": "mood", "text": "Frustrated"}]}`;

/**
 * The JSON Schema the model's reply is held to: a flat list of tasks and
 * moods. Extra fields are allowed, since Workers AI refuses a reply that
 * misses the schema outright and the client parses the reply again anyway,
 * reading only the fields it knows.
 */
export const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["task", "mood"] },
          text: { type: "string" },
        },
        required: ["kind", "text"],
      },
    },
  },
  required: ["entries"],
} as const;
