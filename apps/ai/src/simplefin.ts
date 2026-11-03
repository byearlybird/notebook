import { Err, isRecord, isCount, Ok, parseString } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/**
 * SimpleFIN Bridge's hosts. Only they are fetched, so the routes are no
 * general proxy (docs/decisions/ai-worker.md). SimpleFIN is an open protocol
 * with other servers, but Bridge is the one people sign up for.
 */
const BRIDGE_HOSTS = new Set(["bridge.simplefin.org", "beta-bridge.simplefin.org"]);

const MAX_TOKEN_CHARS = 2048;

const isBridgeURL = (url: URL): boolean =>
  url.protocol === "https:" && url.port === "" && BRIDGE_HOSTS.has(url.hostname);

/**
 * The claim URL a setup token holds, from a request body `{ token }`. A setup
 * token is a claim URL in Base64 (https://www.simplefin.org/protocol.html).
 */
export function parseClaimRequest(body: unknown): Result<URL, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const token = parseString(body.token, "setup token");
  if (!token.ok) return token;
  const invalid = Err({ kind: "invalid", label: "setup token" } as const);
  if (token.value.length > MAX_TOKEN_CHARS) return invalid;
  let text: string;
  try {
    text = atob(token.value.trim());
  } catch {
    return invalid;
  }
  const url = URL.parse(text.trim());
  if (url === null || !isBridgeURL(url) || url.username !== "" || url.password !== "") {
    return invalid;
  }
  return Ok(url);
}

/** The access URL a claim returns: a Bridge URL with the credentials in it. */
export function parseAccessURL(text: string): Result<URL, ParseError> {
  const url = text.length <= MAX_TOKEN_CHARS ? URL.parse(text.trim()) : null;
  if (url === null || !isBridgeURL(url) || url.username === "" || url.password === "") {
    return Err({ kind: "invalid", label: "access URL" });
  }
  return Ok(url);
}

/** The accounts request to send Bridge, with the credentials split out of the URL. */
export type AccountsRequest = { readonly url: URL; readonly authorization: string };

/**
 * The request for a body `{ accessUrl, startDate }`, `startDate` in Unix
 * seconds. Pending transactions are left out, as Bridge does by default:
 * nothing promises a pending one keeps its ID once it posts.
 */
export function parseAccountsRequest(body: unknown): Result<AccountsRequest, ParseError> {
  if (!isRecord(body)) return Err({ kind: "invalid", label: "request body" });
  const text = parseString(body.accessUrl, "access URL");
  if (!text.ok) return text;
  const access = parseAccessURL(text.value);
  if (!access.ok) return access;
  if (!isCount(body.startDate)) return Err({ kind: "invalid", label: "start date" });

  // A fetch refuses a URL with credentials in it, so they go in the header. A URL keeps them
  // percent-encoded, so they are ASCII, as btoa needs; Bridge's are letters and digits anyway.
  const credentials = `${access.value.username}:${access.value.password}`;
  const url = new URL(access.value);
  url.username = "";
  url.password = "";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/accounts`;
  url.search = new URLSearchParams({
    version: "2",
    "start-date": String(body.startDate),
  }).toString();
  return Ok({ url, authorization: `Basic ${btoa(credentials)}` });
}

/** Whether a reply is an account set, by its outline only: the budget reads the rest. */
export function isAccountSet(text: string): boolean {
  try {
    const json: unknown = JSON.parse(text);
    return isRecord(json) && Array.isArray(json.accounts);
  } catch {
    return false;
  }
}
