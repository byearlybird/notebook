import type { Branded } from "./brand";
import { absurd, Err, Ok } from "./result";
import type { Result } from "./result";

/** Why a value from outside failed to parse. `label` names the value, in lower case. */
export type ParseError =
  | { readonly kind: "invalid"; readonly label: string }
  | { readonly kind: "too-small"; readonly label: string; readonly min: number }
  | {
      readonly kind: "out-of-range";
      readonly label: string;
      readonly min: number;
      readonly max: number;
    }
  | {
      readonly kind: "too-large";
      readonly label: string;
      readonly max: number;
      readonly unit: string;
    }
  | { readonly kind: "out-of-order"; readonly label: string }
  // Starling's relay refuses a payload without a key ID: plaintext must never sync.
  | { readonly kind: "unencrypted" };

const capitalized = (label: string): string => label.charAt(0).toUpperCase() + label.slice(1);

/** A parse error as a sentence, for a response body or an exception. */
export function describeParseError(error: ParseError): string {
  switch (error.kind) {
    case "invalid":
      return `Invalid ${error.label}`;
    case "too-small":
      return `${capitalized(error.label)} must be a safe integer of at least ${error.min}`;
    case "out-of-range":
      return `${capitalized(error.label)} must be from ${error.min} to ${error.max}`;
    case "too-large":
      return `${capitalized(error.label)} can be at most ${error.max} ${error.unit}`;
    case "out-of-order":
      return `${capitalized(error.label)} must increase`;
    case "unencrypted":
      return "Invalid key ID: payloads must be encrypted";
    default:
      return absurd(error);
  }
}

/**
 * The value of an Ok. For an Err, throws a TypeError that starts with `what`,
 * for input no caller can handle, such as a malformed response from a server or a broken relay.
 */
export function orThrow<T>(result: Result<T, ParseError>, what: string): T {
  if (!result.ok) throw new TypeError(`${what}: ${describeParseError(result.error)}`);
  return result.value;
}

/** Whether a value is an object that is not an array: the shape of a JSON object, before its fields are checked. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The value JSON `text` encodes, before its shape is checked; `label` names the text, such as "backup file". */
export function parseJSON(text: string, label: string): Result<unknown, ParseError> {
  try {
    return Ok(JSON.parse(text));
  } catch {
    return Err({ kind: "invalid", label });
  }
}

/** A string. */
export function parseString(value: unknown, label: string): Result<string, ParseError> {
  return typeof value === "string" ? Ok(value) : Err({ kind: "invalid", label });
}

/** Null, or a value `parse` accepts. */
export function parseNullable<T>(
  value: unknown,
  parse: (value: unknown) => Result<T, ParseError>,
): Result<T | null, ParseError> {
  return value === null ? Ok(null) : parse(value);
}

/** Whether a value is an ID string: non-empty, and at most 128 characters. */
export const isID = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;

/** An ID string, branded as `ID`. Each brand's parser is the one caller for its brand. */
export function parseID<ID extends Branded<string, string>>(
  value: unknown,
  label: string,
): Result<ID, ParseError> {
  return isID(value) ? Ok(value as ID) : Err({ kind: "invalid", label });
}

/** Whether a value is a safe integer of at least `min`. */
export const isCount = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min;

/** A safe integer of at least `min`. */
export function parseCount(value: unknown, label: string, min = 0): Result<number, ParseError> {
  return isCount(value, min) ? Ok(value) : Err({ kind: "too-small", label, min });
}

/** One of `values`, such as a member of a string union kept as an `as const` array. */
export function parseOneOf<const T extends readonly unknown[]>(
  values: T,
  value: unknown,
  label: string,
): Result<T[number], ParseError> {
  return values.includes(value) ? Ok(value as T[number]) : Err({ kind: "invalid", label });
}

/** An array whose every item parses, or the first item's error. */
export function parseArray<T>(
  value: unknown,
  parseItem: (item: unknown) => Result<T, ParseError>,
  label: string,
): Result<T[], ParseError> {
  if (!Array.isArray(value)) return Err({ kind: "invalid", label });
  const items: T[] = [];
  for (const item of value) {
    const parsed = parseItem(item);
    if (!parsed.ok) return parsed;
    items.push(parsed.value);
  }
  return Ok(items);
}
