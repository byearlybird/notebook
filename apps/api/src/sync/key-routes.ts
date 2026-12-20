import { ORPCError } from "@orpc/server";
import { absurd } from "@studio/utils";
import { os } from "../orpc";

export const keys = os.keys.router({
  read: os.keys.read.handler(async ({ context }) => {
    const user = await context.user();
    if (!user) throw new ORPCError("UNAUTHORIZED", { message: "Sign in to read your key" });
    return { bundle: await context.keys.bundleFor(user.userID) };
  }),

  save: os.keys.save.handler(async ({ input, context, errors }) => {
    const user = await context.user();
    if (!user) throw new ORPCError("UNAUTHORIZED", { message: "Sign in to save your key" });
    const saved = await context.keys.saveBundle(user, input.bundle, input.replaces);
    switch (saved.kind) {
      case "saved":
        return { account: saved.account };
      case "conflict":
        throw errors.KEY_CONFLICT({
          message: "Your key changed on another device; unlock with its passphrase instead",
        });
      default:
        return absurd(saved);
    }
  }),
});
