import { MIN_PASSPHRASE_LENGTH } from "@byearlybird/starling-client";
import type { FormField } from "./dialog-form";

export const NEW_PASSPHRASE: FormField = {
  name: "passphrase",
  label: "Passphrase",
  type: "password",
  autoComplete: "new-password",
};

export const CONFIRMATION: FormField = {
  name: "confirmation",
  label: "Repeat it",
  type: "password",
  autoComplete: "new-password",
};

export const NEW_PASSPHRASE_FIELDS: readonly FormField[] = [NEW_PASSPHRASE, CONFIRMATION];

export const NO_RECOVERY =
  "Nobody can recover it for you: if you forget it, you can only start over, which deletes your synced routines and workouts.";

/** Why a new passphrase can't be used, or null when it can. */
export function passphraseProblem({
  passphrase = "",
  confirmation = "",
}: Record<string, string>): string | null {
  // Counts code points, as Starling does.
  if (Array.from(passphrase).length < MIN_PASSPHRASE_LENGTH) {
    return `A passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`;
  }
  if (passphrase !== confirmation) return "The passphrases don't match";
  return null;
}
