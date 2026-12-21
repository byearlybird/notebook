import { KeyBundleSchema } from "./account-key";
import type { KeyBundle } from "./account-key";
import * as z from "zod/mini";
import type { User } from "@studio/contract";
import type { ApiClient } from "@studio/contract/client";
import type { KeyID } from "@studio/contract/ids";

export interface KeyClient {
  read(): Promise<KeyBundle | null>;
  /**
   * `replaces` is null for the account's first key. Resolves with the account as saved, since a new
   * key moves it to a new space. Rejects with a `KEY_CONFLICT` ORPCError when the account's key is
   * no longer `replaces`.
   */
  save(bundle: KeyBundle, replaces: KeyID | null): Promise<User>;
}

// The contract checks only what the server relies on, so the rest is checked here.
const SavedBundleSchema = z.nullable(KeyBundleSchema);

export function httpKeyClient(api: ApiClient): KeyClient {
  return {
    async read() {
      const { bundle } = await api.keys.read();
      const parsed = SavedBundleSchema.safeParse(bundle);
      // Not Zod's own error, whose message is a list of issues and would reach the screen.
      if (!parsed.success) throw new TypeError("Invalid server response", { cause: parsed.error });
      return parsed.data;
    },
    async save(bundle, replaces) {
      return (await api.keys.save({ bundle, replaces })).account;
    },
  };
}
