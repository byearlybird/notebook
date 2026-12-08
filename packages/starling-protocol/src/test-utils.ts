import { parseKeyID, parseSpaceID } from "./ids";
import { describeParseError } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/** A parse's value, for tests whose input is valid: input a parser would refuse fails the test, saying why. */
export function valid<T>(result: Result<T, ParseError>): T {
  if (!result.ok) throw new Error(describeParseError(result.error));
  return result.value;
}

// Values for tests, parsed as the server or client parses them, so tests name
// IDs with plain literals and never cast.
export const spaceID = (value: string) => valid(parseSpaceID(value));
export const keyID = (value: string) => valid(parseKeyID(value));
