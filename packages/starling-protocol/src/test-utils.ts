import { parseDatabaseID, parseKeyID, parseSpaceID } from "./ids";
import { describeParseError } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

export function valid<T>(result: Result<T, ParseError>): T {
  if (!result.ok) throw new Error(describeParseError(result.error));
  return result.value;
}

export const spaceID = (value: string) => valid(parseSpaceID(value));
export const keyID = (value: string) => valid(parseKeyID(value));
export const databaseID = (value: string) => valid(parseDatabaseID(value));
