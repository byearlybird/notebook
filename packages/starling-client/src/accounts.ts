import { describeParseError, isRecord, orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { getJSON, postJSON, send } from "./db/http";
import type { Fetch } from "./db/http";

/** The server's sign-in routes. Every method rejects with a RelayError carrying the server's message when it refuses a request. */
export interface AccountClient {
  /** The user of the current session, with the space their data syncs with, or null when signed out. Rejects when the server cannot be reached. */
  current(): Promise<User | null>;
  requestCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<User>;
  signOut(): Promise<void>;
  /** Deletes the current session's account and everything it synced, in every app. */
  deleteAccount(): Promise<void>;
}

/**
 * The `auth/*` routes `createServer` in `@byearlybird/starling-server` serves, and the
 * relay's `me` for the current session, below `base`. Signing in sets the session
 * cookie, which `request`, the app shell's `fetch`, keeps and scripts cannot read.
 */
export function httpAccountClient(base: URL, request: Fetch): AccountClient {
  return {
    async current() {
      const { me } = await getJSON(request, new URL("me", base));
      return me === null ? null : orThrow(parseUser(me), "Invalid server response");
    },
    async requestCode(email) {
      await postJSON(request, new URL("auth/code", base), { email });
    },
    async verifyCode(email, code) {
      const { account } = await postJSON(request, new URL("auth/verify", base), { email, code });
      return orThrow(parseUser(account), "Invalid server response");
    },
    async signOut() {
      await send(request, new URL("auth/sign-out", base), { method: "POST", cache: "no-store" });
    },
    async deleteAccount() {
      await send(request, new URL("auth/delete-account", base), {
        method: "POST",
        cache: "no-store",
      });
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

/** Keeps the session in `localStorage`. */
export function localSessionCache(storage: Storage, key: string): SessionCache {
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
