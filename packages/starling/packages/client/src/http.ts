import { isRecord } from "@starling/protocol/is-record";
import { relayPath } from "@starling/protocol/routes";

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
export async function refusal(response: Response): Promise<never> {
  const result: unknown = await response.json().catch(() => undefined);
  throw new RelayError(
    response.status,
    isRecord(result) && typeof result.error === "string"
      ? result.error
      : `Relay request failed: ${response.status}`,
  );
}

/** GETs a JSON object, uncached; see `send`. */
export function getJSON(url: URL, init: RequestInit = {}): Promise<Record<string, unknown>> {
  return send(url, { cache: "no-store", ...init });
}

/** POSTs `body` as JSON, uncached; see `send`. */
export function postJSON(
  url: URL,
  body: unknown,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    ...init,
  });
}

/** Sends a request and returns its JSON object, rejecting with a RelayError when the relay refuses it. */
export async function send(url: URL, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, init);
  if (!response.ok) return refusal(response);
  const result: unknown = await response.json().catch(() => undefined);
  if (!isRecord(result)) throw new TypeError("Invalid relay response");
  return result;
}
