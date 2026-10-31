import { absurd, isRecord } from "@studio/utils";
import { relayPath } from "@byearlybird/starling-protocol/routes";

// Requests to the server's routes below relay/, shared by the relay transport, sign-in and keys.

/**
 * The relay's answer to a request it refused, with the HTTP status and the
 * relay's message.
 */
export class RelayError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "RelayError";
  }
}

/** Where a client keeps its session token, when its requests carry one. */
export interface TokenStore {
  read(): string | null;
  write(token: string | null): void;
}

/** How requests to the server carry the session. */
export type Credentials =
  /** The page's cookies, which the browser sends itself and scripts cannot read: apps in a browser. */
  | { readonly kind: "cookie" }
  /**
   * A session token, kept in `tokens` and sent as a bearer token: clients
   * without a browser's cookies, such as a CLI on Node, whose WebSocket can
   * send headers, which a browser's cannot.
   */
  | { readonly kind: "token"; readonly tokens: TokenStore };

export const cookieCredentials: Credentials = { kind: "cookie" };

/** The headers that carry the session, which the browser adds itself for cookies. */
export function sessionHeaders(credentials: Credentials): Record<string, string> {
  switch (credentials.kind) {
    case "cookie":
      return {};
    case "token": {
      const token = credentials.tokens.read();
      return token === null ? {} : { authorization: `Bearer ${token}` };
    }
    default:
      return absurd(credentials);
  }
}

/**
 * Where a Starling server's routes are: `relay/` below `base`, which is a base
 * path on the page's origin, such as `/sync`, or an absolute URL, such as
 * `https://api.example.com/sync`. By default, /relay/ on the page's origin.
 */
export function relayBase(base: string | URL = "/"): URL {
  if (!globalThis.location && !URL.canParse(base))
    throw new TypeError("A relative base needs a web page; pass an absolute URL");
  const url = new URL(base, globalThis.location?.origin);
  url.pathname = relayPath(url.pathname);
  url.search = "";
  url.hash = "";
  return url;
}

/** Rejects with the relay's refusal, carrying its message when it sent one. */
async function refusal(response: Response): Promise<never> {
  const result: unknown = await response.json().catch(() => undefined);
  throw new RelayError(
    response.status,
    isRecord(result) && typeof result.error === "string"
      ? result.error
      : `Relay request failed: ${response.status}`,
  );
}

/** GETs a JSON object, uncached; see `send`. */
export function getJSON(
  url: URL,
  credentials: Credentials,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(url, credentials, { cache: "no-store", ...init });
}

/** POSTs `body` as JSON, uncached; see `send`. */
export function postJSON(
  url: URL,
  body: unknown,
  credentials: Credentials,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(url, credentials, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    ...init,
  });
}

/**
 * Sends a request with the session's `credentials` and returns its JSON
 * object, rejecting with a RelayError when the relay refuses it.
 */
export async function send(
  url: URL,
  credentials: Credentials,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(sessionHeaders(credentials))) headers.set(name, value);
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) return refusal(response);
  const result: unknown = await response.json().catch(() => undefined);
  if (!isRecord(result)) throw new TypeError("Invalid relay response");
  return result;
}
