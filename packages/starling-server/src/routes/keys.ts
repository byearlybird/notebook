import { failure, invalid, readBody } from "../relay/http";
import type { Route } from "../relay/http";
import { parseKeyID } from "@byearlybird/starling-protocol/ids";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { absurd, Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { AccountContext } from "./context";

/** The key a save replaces: null, or absent, for an account's first. */
function parseReplaces(value: unknown): Result<KeyID | null, ParseError> {
  if (value === undefined || value === null) return Ok(null);
  const keyID = parseKeyID(value);
  return keyID.ok ? keyID : Err({ kind: "invalid", label: "key ID to replace" });
}

/** `keys`: the signed-in account's key bundle, which it reads to unlock sync and saves to set up, reset or change its passphrase. */
export const keyRoutes: Record<string, Route<AccountContext>> = {
  keys: {
    async GET({ user: identify, keys }) {
      const user = await identify();
      if (!user) return failure(401, "Sign in to read your key");
      return { bundle: await keys.bundleFor(user.userID) };
    },
    async POST({ request, user: identify, keys }) {
      const user = await identify();
      if (!user) return failure(401, "Sign in to save your key");
      const body = await readBody(request);
      if (!body.ok) return invalid(body.error);
      const replaces = parseReplaces(body.value.replaces);
      if (!replaces.ok) return invalid(replaces.error);
      const result = await keys.saveBundle(user, body.value.bundle, replaces.value);
      if (!result.ok) return invalid(result.error);
      const saved = result.value;
      switch (saved.kind) {
        case "saved":
          return { account: saved.account };
        case "conflict":
          return failure(
            409,
            "Your key changed on another device; unlock with its passphrase instead",
          );
        default:
          return absurd(saved);
      }
    },
  },
};
