import { absurd } from "@studio/utils";
import { cookieCredentials, getJSON, postJSON, relayBase, sessionHeaders } from "./http";
import type { Credentials } from "./http";
import { parseFeedMessage } from "@byearlybird/starling-protocol/sync";
import type { SyncTransport } from "./sync-client";
import { parseJSON } from "./sync";

/**
 * The server spaces sync through. Calls reject with a RelayError when the
 * relay refuses them, and with the network's error when it cannot be reached.
 */
export type Relay = SyncTransport;

type HttpRelayOptions = {
  /** Where the relay's routes are, such as `relayBase(basePath)`; relative URLs resolve against the page. Defaults to `relayBase()`, /relay/ on the page's origin. */
  url?: string | URL;
  /** How requests carry the session: the page's cookies by default. */
  credentials?: Credentials;
};

/**
 * The relay's routes, which the server's `createServer` serves. Requests carry the
 * session's `credentials`, so the server can read the session.
 */
export function httpRelay({ url: relayURL, credentials }: HttpRelayOptions = {}): Relay {
  const base =
    relayURL === undefined ? relayBase() : new URL(relayURL, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return httpTransport({ url: new URL("sync/", base), credentials });
}

/** How long a closed change feed waits before reconnecting. */
const RECONNECT_DELAY_MS = 5_000;

type HttpTransportOptions = {
  /** Where the relay's sync routes are, such as `sync/` below `relayBase()`. */
  url: string | URL;
  /** How requests carry the session: the page's cookies by default. */
  credentials?: Credentials;
};

// Node's WebSocket (undici) takes request headers in a second argument, which the DOM's types,
// and browsers, do not: there a WebSocket carries only the page's cookies.
type HeaderWebSocket = new (url: URL, init: { headers: Record<string, string> }) => WebSocket;

/** Opens the change feed with the session's credentials. */
function openSocket(url: URL, credentials: Credentials): WebSocket {
  switch (credentials.kind) {
    case "cookie":
      return new WebSocket(url);
    case "token":
      return new (WebSocket as unknown as HeaderWebSocket)(url, {
        headers: sessionHeaders(credentials),
      });
    default:
      return absurd(credentials);
  }
}

/**
 * The relay's routes, which the server's `createServer` serves, and their WebSocket
 * change feed. Requests carry the session's `credentials`, so the app's access
 * check can read its session.
 */
export function httpTransport({
  url: syncURL,
  credentials = cookieCredentials,
}: HttpTransportOptions): SyncTransport {
  const base = new URL(syncURL, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = (path: string, params?: Record<string, string>) => routeURL(base, path, params);
  const post = (path: string, body: object, signal: AbortSignal) =>
    postJSON(url(path), body, credentials, { signal });
  return {
    push: (request, signal) => post("push", request, signal),
    pull: ({ spaceID, deviceID, after, limit }, signal) =>
      getJSON(
        url("pull", {
          space: spaceID,
          device: deviceID,
          after: String(after),
          limit: String(limit),
        }),
        credentials,
        { signal },
      ),
    events(spaceID, onMessage, onConnection) {
      let socket: WebSocket | undefined;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      const connect = () => {
        const feed = url("events", { space: spaceID });
        feed.protocol = feed.protocol === "https:" ? "wss:" : "ws:";
        socket = openSocket(feed, credentials);
        socket.onopen = () => onConnection(true);
        socket.onmessage = ({ data }) => {
          const message = parseFeedMessage(parseJSON(typeof data === "string" ? data : undefined));
          if (message.ok) onMessage(message.value);
          else console.warn("Ignored an unknown change feed message", data);
        };
        socket.onclose = () => {
          onConnection(false);
          if (!stopped) retry = setTimeout(connect, RECONNECT_DELAY_MS);
        };
      };
      connect();
      return () => {
        stopped = true;
        clearTimeout(retry);
        socket?.close();
      };
    },
  };
}

function routeURL(base: URL, path: string, params: Record<string, string> = {}): URL {
  const target = new URL(path, base);
  target.search = new URLSearchParams(params).toString();
  return target;
}
