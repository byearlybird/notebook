import { Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import { parseDatabaseID, parseSpaceID } from "./ids";
import type { DatabaseID, SpaceID } from "./ids";

export const API_PATH = "/api/";

/**
 * Every route, as its path below `API_PATH`. An installed page can run an old client for a while,
 * so a change to a route has to keep answering what that client sends.
 */
export const ROUTES = {
  requestCode: "auth/code",
  verifyCode: "auth/verify",
  signOut: "auth/sign-out",
  deleteAccount: "auth/delete-account",
  me: "me",
  keys: "keys",
  sync: "database/sync",
} as const;

export type SyncedDatabase = { readonly spaceID: SpaceID; readonly database: DatabaseID };

/** A sync names its space and database in the query, as its body is StarlingDB's own. */
export function syncQuery({ spaceID, database }: SyncedDatabase): URLSearchParams {
  return new URLSearchParams({ space: spaceID, database });
}

export function parseSyncQuery(query: URLSearchParams): Result<SyncedDatabase, ParseError> {
  const spaceID = parseSpaceID(query.get("space"));
  if (!spaceID.ok) return spaceID;
  const database = parseDatabaseID(query.get("database"));
  if (!database.ok) return database;
  return Ok({ spaceID: spaceID.value, database: database.value });
}
