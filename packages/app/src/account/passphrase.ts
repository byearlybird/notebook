import { passphraseProblem } from "@byearlybird/starling-client";
import type { AppIdentity } from "../app-identity";
import { formText } from "./form-text";

export function noRecovery(app: AppIdentity): string {
  return `Nobody can recover it for you: if you forget it, you can only start over, which deletes your synced ${app.data}.`;
}

/** Why the new passphrase in `NewPassphraseFields` can't be used, or null when it can. */
export function newPassphraseProblem(form: FormData): string | null {
  const passphrase = formText(form, "passphrase");
  const problem = passphraseProblem(passphrase);
  if (problem) return problem;
  if (passphrase !== formText(form, "confirmation")) return "The passphrases don't match";
  return null;
}
