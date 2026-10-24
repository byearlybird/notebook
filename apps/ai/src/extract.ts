import { Err, isRecord, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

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

/**
 * Past this, a note is more than a glance can take in, so the reply also
 * carries its key points. About a paragraph or two of typing.
 */
export const LONG_TEXT_CHARS = 600;

export type ItemKind = "note" | "task" | "mood";

/** What to ask the model for: every text's tasks and moods, and a long text's key points too. */
export function kindsFor(text: string): readonly ItemKind[] {
  return text.length > LONG_TEXT_CHARS ? ["note", "task", "mood"] : ["task", "mood"];
}

const KIND_NAMES: Record<ItemKind, string> = { note: "key points", task: "tasks", mood: "moods" };

const KIND_RULES: Record<ItemKind, string> = {
  note: `- "note": a key point of the writing, so the whole can be skimmed: an idea, decision, fact or thread that matters. A handful at most, fewer for shorter writing; skip asides and anything already a task or mood.`,
  task: `- "task": something the writer still has to do and says so (need to, should, must, remember to, going to). Something they already did, or merely mention, is not a task.`,
  mood: `- "mood": how the writer feels, or their emotional state.`,
};

/**
 * The instructions for pulling `kinds` out of a person's writing. Only the
 * kinds asked for are described, so a short note's prompt says nothing about
 * key points and the model has no reason to invent them.
 */
export function systemPrompt(kinds: readonly ItemKind[]): string {
  const rules = kinds.map((kind) => KIND_RULES[kind]).join("\n");
  const names = kinds.map((kind) => KIND_NAMES[kind]).join(", ");
  return `You pull the ${names} out of a person's unstructured writing for their notebook. The writing is a stream of thoughts: it may wander between subjects and be messy or unpunctuated. The writing itself is kept as it is, so return only what is listed here, in the order it comes up:
${rules}

Write each one short, in the writer's voice: "Call the dentist about the crown", "Frustrated with work". Keep their meaning, including any day they name; never add information, advice or commentary. Merge repeats into one. Leave out everything else. If there is nothing of these kinds, return no entries.

Reply with JSON only, in this shape:
{"entries": [{"kind": "task", "text": "Walk the dog"}, {"kind": "mood", "text": "Frustrated"}]}`;
}

/**
 * The JSON Schema the model's reply is held to: a flat list of entries of
 * `kinds`. Extra fields are allowed, since Workers AI refuses a reply that
 * misses the schema outright and the client parses the reply again anyway,
 * reading only the fields it knows.
 */
export function outputSchema(kinds: readonly ItemKind[]) {
  return {
    type: "object",
    properties: {
      entries: {
        type: "array",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: kinds },
            text: { type: "string" },
          },
          required: ["kind", "text"],
        },
      },
    },
    required: ["entries"],
  } as const;
}
