import { orThrow } from "@studio/utils";
import { parseUser } from "@byearlybird/starling-protocol/account";
import type { User } from "@byearlybird/starling-protocol/account";
import { ROUTES } from "@byearlybird/starling-protocol/routes";
import { postJSON } from "./http";
import type { Fetch } from "./http";

// How a user proves who they are: the part another way to sign in replaces. The session only
// hears who signed in.

/** Each rejects with a ServerError when the server refuses the request. */
export type SignInActions = {
  requestCode: (email: string) => Promise<void>;
  /** What this device made before signing in joins the account. */
  verifyCode: (email: string, code: string) => Promise<void>;
};

/** `signedInAs` is told the user once the server has set their session. */
export function httpSignIn(
  base: URL,
  request: Fetch,
  signedInAs: (user: User) => Promise<void>,
): SignInActions {
  return {
    async requestCode(email) {
      await postJSON(request, new URL(ROUTES.requestCode, base), { email });
    },
    async verifyCode(email, code) {
      const { account } = await postJSON(request, new URL(ROUTES.verifyCode, base), {
        email,
        code,
      });
      await signedInAs(orThrow(parseUser(account), "Invalid server response"));
    },
  };
}
