import { isSqlValue } from "./types";
import type { Row, SqlValue } from "./types";

// Every tab runs a worker that waits for the database's lock; the one holding it owns the database's
// files, which `opfs-sahpool` lets only one connection open, and runs every tab's transactions on its
// connection. Tabs reach it over a BroadcastChannel, since a page cannot pass a port to a worker in
// another tab. Tabs may run older or newer code, so every message is parsed like any input.

/** Held by the worker that owns `name`'s files. */
export const ownerLock = (name: string) => `byearlybird-sqlite:${name}`;
/** Held by a client for as long as it is open, so the owner learns when it goes and rolls back what it left open. */
export const clientLock = (client: string) => `byearlybird-sqlite-client:${client}`;
export const channelName = (name: string) => `byearlybird-sqlite:${name}`;

export type Operation = { readonly sql: string; readonly params: readonly SqlValue[] };

/** `tx` is the ID of the request that began the transaction. */
export type Request =
  | { readonly kind: "begin" }
  | { readonly kind: "run"; readonly tx: number; readonly operation: Operation }
  | { readonly kind: "commit"; readonly tx: number }
  | { readonly kind: "rollback"; readonly tx: number }
  | { readonly kind: "delete" };

export type Reply =
  | { readonly kind: "done"; readonly value: unknown }
  | { readonly kind: "failed"; readonly message: string };

/** Requests and replies name the owner they are for, so one that a new owner overhears is ignored. */
export type Message =
  | { readonly kind: "who-owns" }
  | { readonly kind: "owner"; readonly owner: string }
  | {
      readonly kind: "request";
      readonly owner: string;
      readonly client: string;
      readonly id: number;
      readonly request: Request;
    }
  | {
      readonly kind: "reply";
      readonly owner: string;
      readonly client: string;
      readonly id: number;
      readonly reply: Reply;
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isID = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isParams = (value: unknown): value is SqlValue[] =>
  Array.isArray(value) && value.every(isSqlValue);

/** A message from the channel, or `undefined` for one this version does not understand. */
export function parseMessage(value: unknown): Message | undefined {
  if (!isRecord(value)) return undefined;
  switch (value.kind) {
    case "who-owns":
      return { kind: "who-owns" };
    case "owner":
      return typeof value.owner === "string" ? { kind: "owner", owner: value.owner } : undefined;
    case "request": {
      const { owner, client, id } = value;
      if (typeof owner !== "string" || typeof client !== "string" || !isID(id)) return undefined;
      const request = parseRequest(value.request);
      return request && { kind: "request", owner, client, id, request };
    }
    case "reply": {
      const { owner, client, id, reply } = value;
      if (typeof owner !== "string" || typeof client !== "string" || !isID(id) || !isRecord(reply))
        return undefined;
      if (reply.kind === "done")
        return { kind: "reply", owner, client, id, reply: { kind: "done", value: reply.value } };
      if (reply.kind === "failed" && typeof reply.message === "string")
        return {
          kind: "reply",
          owner,
          client,
          id,
          reply: { kind: "failed", message: reply.message },
        };
      return undefined;
    }
    default:
      return undefined;
  }
}

function parseRequest(value: unknown): Request | undefined {
  if (!isRecord(value)) return undefined;
  switch (value.kind) {
    case "begin":
    case "delete":
      return { kind: value.kind };
    case "run": {
      if (!isID(value.tx)) return undefined;
      const operation = parseOperation(value.operation);
      return operation && { kind: "run", tx: value.tx, operation };
    }
    case "commit":
    case "rollback":
      return isID(value.tx) ? { kind: value.kind, tx: value.tx } : undefined;
    default:
      return undefined;
  }
}

function parseOperation(value: unknown): Operation | undefined {
  if (!isRecord(value)) return undefined;
  const { sql, params } = value;
  if (typeof sql !== "string" || !isParams(params)) return undefined;
  return { sql, params };
}

/** What a `run` replies with, as rows keyed by column name. */
export function parseResult(value: unknown): Row[] {
  if (
    !isRecord(value) ||
    !Array.isArray(value.columns) ||
    !value.columns.every((column) => typeof column === "string") ||
    !Array.isArray(value.rows) ||
    !value.rows.every(isParams)
  )
    throw new TypeError("SQLite's owner replied with something other than rows");
  const columns = value.columns as string[];
  return value.rows.map((values) => {
    const row: Row = {};
    columns.forEach((column, index) => (row[column] = values[index] ?? null));
    return row;
  });
}
