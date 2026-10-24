import { Err, isRecord, Ok, parseArray, parseOneOf, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { EntryKind } from "../entries/entry-schema";

/**
 * A key point (as a note), task or mood the ai service pulled out of a note.
 * Key points come only for a long note.
 */
export type ExtractedItem = {
  readonly kind: EntryKind;
  readonly text: string;
};

const KINDS = ["note", "task", "mood"] as const satisfies readonly EntryKind[];

function parseExtractedItem(value: unknown): Result<ExtractedItem, ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "entry" });
  const kind = parseOneOf(KINDS, value.kind, "entry kind");
  if (!kind.ok) return kind;
  const text = parseString(value.text, "entry text");
  if (!text.ok) return text;
  return Ok({ kind: kind.value, text: text.value });
}

/**
 * The service's reply, `{ entries }`, as the items it found. The
 * model wrote it, so this is where its output becomes trusted data: a shape it
 * strayed from is refused whole rather than guessed at.
 */
export function parseExtractResponse(value: unknown): Result<ExtractedItem[], ParseError> {
  if (!isRecord(value)) return Err({ kind: "invalid", label: "extract response" });
  return parseArray(value.entries, parseExtractedItem, "entries");
}
