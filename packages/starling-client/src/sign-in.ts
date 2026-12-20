import type { User } from "@studio/contract";
import type { ApiClient } from "@studio/contract/client";

// How a user proves who they are: the part another way to sign in replaces. The session only
// hears who signed in.

/** Each rejects with an ORPCError when the server refuses the request. */
export type SignInActions = {
  requestCode: (email: string) => Promise<void>;
  /** What this device made before signing in joins the account. */
  verifyCode: (email: string, code: string) => Promise<void>;
};

/** `signedInAs` is told the user once the server has set their session. */
export function httpSignIn(
  api: ApiClient,
  signedInAs: (user: User) => Promise<void>,
): SignInActions {
  return {
    async requestCode(email) {
      await api.auth.requestCode({ email });
    },
    async verifyCode(email, code) {
      const { account } = await api.auth.verifyCode({ email, code });
      await signedInAs(account);
    },
  };
}
