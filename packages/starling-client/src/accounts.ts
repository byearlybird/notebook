import { describeParseError, isRecord, orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { getJSON, postJSON, send } from "./http";
import type { Fetch } from "./http";

/** Every method rejects with a ServerError when the server refuses a request. */
export interface AccountClient {
  /** Null when signed out. Rejects when the server cannot be reached. */
  current(): Promise<User | null>;
  requestCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<User>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
}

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

export type SavedSession = { account: User };

export interface SessionCache {
  read(): SavedSession | null;
  write(session: SavedSession | null): void;
}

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

export function memorySessionCache(initial: SavedSession | null = null): SessionCache {
  let saved = initial;
  return {
    read: () => saved,
    write: (session) => {
      saved = session;
    },
  };
}
