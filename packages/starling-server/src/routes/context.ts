import type { User } from "@byearlybird/starling-protocol/account";
import type { Auth } from "../auth";
import type { Keys } from "../keys";
import type { SpaceObject } from "../relay/space";

/**
 * What a sync route gets: the request, who sent it, looked up on the first
 * call so routes that never ask skip the lookup, and the spaces.
 */
export type RelayContext = {
  request: Request;
  user: () => Promise<User | null>;
  spaces: DurableObjectNamespace<SpaceObject>;
};

/** What a sign-in or key route gets: a relay route's context and the accounts and keys stores. */
export type AccountContext = RelayContext & { auth: Auth; keys: Keys };
