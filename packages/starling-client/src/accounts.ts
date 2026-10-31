import { absurd, describeParseError, isRecord, orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { cookieCredentials, getJSON, postJSON, send } from "./db/http";
import type { Credentials, TokenStore } from "./db/http";

/** The server's sign-in routes. Every method rejects with a RelayError carrying the server's message when it refuses a request. */
export interface AccountClient {
  /** The user of the current session, with the space their data syncs with, or null when signed out. Rejects when the server cannot be reached. */
  current(): Promise<User | null>;
  requestCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<User>;
  signOut(): Promise<void>;
}

/**
 * The `auth/*` routes `createServer` in `@byearlybird/starling-server` serves, and the
 * relay's `me` for the current session, below `base`, a `relayBase`. With
 * cookies, signing in sets the session cookie; with a token, it saves the
 * token the server answers with, and signing out removes it.
 */
export function httpAccountClient(
  base: URL,
  credentials: Credentials = cookieCredentials,
): AccountClient {
  async function signIn(email: string, code: string): Promise<User> {
    switch (credentials.kind) {
      case "cookie":
        return orThrow(
          parseUser(
            (await postJSON(new URL("auth/verify", base), { email, code }, credentials)).account,
          ),
          "Invalid server response",
        );
      case "token": {
        const { account, sessionToken } = await postJSON(
          new URL("auth/token", base),
          { email, code },
          credentials,
        );
        if (typeof sessionToken !== "string" || !sessionToken)
          throw new TypeError("Invalid server response");
        const user = orThrow(parseUser(account), "Invalid server response");
        credentials.tokens.write(sessionToken);
        return user;
      }
      default:
        return absurd(credentials);
    }
  }
  return {
    async current() {
      const { me } = await getJSON(new URL("me", base), credentials);
      return me === null ? null : orThrow(parseUser(me), "Invalid server response");
    },
    async requestCode(email) {
      await postJSON(new URL("auth/code", base), { email }, credentials);
    },
    verifyCode: signIn,
    async signOut() {
      await send(new URL("auth/sign-out", base), credentials, {
        method: "POST",
        cache: "no-store",
      });
      if (credentials.kind === "token") credentials.tokens.write(null);
    },
  };
}

/**
 * The last session this device saw, so it can keep working as that account,
 * and syncing its space, while the server is unreachable.
 */
export type SavedSession = { account: User };

export interface SessionCache {
  read(): SavedSession | null;
  write(session: SavedSession | null): void;
}

/** What the session cache and token store need of `localStorage`, which Node's file store has too. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Keeps the session in `localStorage`, which every tab of the origin shares, or another store like it. */
export function localSessionCache(storage: KeyValueStore, key: string): SessionCache {
  return {
    read() {
      const saved = storage.getItem(key);
      if (saved === null) return null;
      // Only an offline start reads it, and the next session the server confirms replaces it.
      let value: unknown;
      try {
        value = JSON.parse(saved);
      } catch (error) {
        console.warn("Ignored an unreadable saved session", error);
        return null;
      }
      // Sessions saved before they carried the space fail here, and the next confirmed session replaces them.
      const account = parseUser(isRecord(value) ? value.account : undefined);
      if (!account.ok) {
        console.warn("Ignored an unreadable saved session", describeParseError(account.error));
        return null;
      }
      return { account: account.value };
    },
    write(session) {
      if (session) storage.setItem(key, JSON.stringify(session));
      else storage.removeItem(key);
    },
  };
}

/** Keeps a session token under `key` in `storage`, such as Node's `fileStore`. */
export function storedTokens(storage: KeyValueStore, key: string): TokenStore {
  return {
    read: () => storage.getItem(key) || null,
    write(token) {
      if (token) storage.setItem(key, token);
      else storage.removeItem(key);
    },
  };
}

/** A session cache in memory, starting from `initial`, for tests. */
export function memorySessionCache(initial: SavedSession | null = null): SessionCache {
  let saved = initial;
  return {
    read: () => saved,
    write: (session) => {
      saved = session;
    },
  };
}
