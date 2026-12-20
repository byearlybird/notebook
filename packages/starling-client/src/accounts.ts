import * as z from "zod/mini";
import { UserSchema } from "@studio/contract";
import type { User } from "@studio/contract";
import type { ApiClient } from "@studio/contract/client";

/** Every method rejects with an ORPCError when the server refuses a request. */
export interface AccountClient {
  /** Null when signed out. Rejects when the server cannot be reached. */
  current(): Promise<User | null>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
}

export function httpAccountClient(api: ApiClient): AccountClient {
  return {
    async current() {
      return (await api.me()).me;
    },
    async signOut() {
      await api.auth.signOut();
    },
    async deleteAccount() {
      await api.auth.deleteAccount();
    },
  };
}

const SavedSessionSchema = z.object({ account: UserSchema });
export type SavedSession = z.infer<typeof SavedSessionSchema>;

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
      try {
        return SavedSessionSchema.parse(JSON.parse(saved));
      } catch (error) {
        console.warn("Ignored an unreadable saved session", error);
        return null;
      }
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
