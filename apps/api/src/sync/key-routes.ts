import { failure, invalid, readBody } from "../route";
import type { Route } from "../route";
import { parseKeyID } from "@byearlybird/starling-protocol/ids";
import type { KeyID } from "@byearlybird/starling-protocol/ids";
import { ROUTES } from "@byearlybird/starling-protocol/routes";
import { absurd, Err, Ok } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";
import type { AccountContext } from "../context";

function parseReplaces(value: unknown): Result<KeyID | null, ParseError> {
  if (value === undefined || value === null) return Ok(null);
  const keyID = parseKeyID(value);
  return keyID.ok ? keyID : Err({ kind: "invalid", label: "key ID to replace" });
}

export const keyRoutes: Record<string, Route<AccountContext>> = {
  [ROUTES.keys]: {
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
