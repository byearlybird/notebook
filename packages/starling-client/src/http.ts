import { isRecord } from "@studio/utils";

export class ServerError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ServerError";
  }
}

export const isSessionRefused = (error: unknown): boolean =>
  error instanceof ServerError && error.status === 401;

async function refusal(response: Response): Promise<never> {
  const result: unknown = await response.json().catch(() => undefined);
  throw new ServerError(
    response.status,
    isRecord(result) && typeof result.error === "string"
      ? result.error
      : `Request failed: ${response.status}`,
  );
}

/** The app's `fetch`, which names the app to a server that serves several. */
export type Fetch = typeof fetch;

export function getJSON(
  request: Fetch,
  url: URL,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  return send(request, url, { cache: "no-store", ...init });
}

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

export async function send(
  request: Fetch,
  url: URL,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await request(url, init);
  if (!response.ok) return refusal(response);
  const result: unknown = await response.json().catch(() => undefined);
  if (!isRecord(result)) throw new TypeError("Invalid server response");
  return result;
}
