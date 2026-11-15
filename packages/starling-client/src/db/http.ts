import { isRecord } from "@studio/utils";

// Requests to the server's routes, shared by the relay transport, sign-in and keys.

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

/** Whether the server refused a request for want of a session, which may have ended. */
export const isSessionRefused = (error: unknown): boolean =>
  error instanceof RelayError && error.status === 401;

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

/**
 * How requests reach the server: the app shell's `fetch`, such as the one from Tauri's HTTP
 * plugin, which keeps the session cookie. The page's own would be a cross-origin request,
 * sent without it (docs/decisions/tauri-apps.md).
 */
export type Fetch = typeof fetch;

/** GETs a JSON object, uncached; see `send`. */
export function getJSON(
  request: Fetch,
  url: URL,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(request, url, { cache: "no-store", ...init });
}

/** POSTs `body` as JSON, uncached; see `send`. */
export function postJSON(
  request: Fetch,
  url: URL,
  body: unknown,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(request, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    ...init,
  });
}

/**
 * Sends a request with `request`, which carries the session, and returns its JSON object,
 * rejecting with a RelayError when the relay refuses it.
 */
export async function send(
  request: Fetch,
  url: URL,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await request(url, init);
  if (!response.ok) return refusal(response);
  const result: unknown = await response.json().catch(() => undefined);
  if (!isRecord(result)) throw new TypeError("Invalid relay response");
  return result;
}
