import { Err, isRecord, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseSpaceID } from "./ids";
import type { SpaceID } from "./ids";

// The signed-in user, as the relay's `me` route sends it and the client parses it.

/** A signed-in user, as the relay reports them, with the ID of the personal space they sync. */
export type User = { userID: string; email: string; spaceID: SpaceID };

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

export function parseUser(value: unknown): Result<User, ParseError> {
  if (!isRecord(value) || !isString(value.userID) || !isString(value.email))
    return Err({ kind: "invalid", label: "user" });
  const spaceID = parseSpaceID(value.spaceID);
  if (!spaceID.ok) return Err({ kind: "invalid", label: "user" });
  return Ok({ userID: value.userID, email: value.email, spaceID: spaceID.value });
}
