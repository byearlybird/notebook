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
