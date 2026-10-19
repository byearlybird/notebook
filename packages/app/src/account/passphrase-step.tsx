import type { Session, StarlingActions } from "@byearlybird/starling-client";
import { absurd } from "@studio/utils";
import { Button, DialogClose, DialogDescription, DialogPopup, DialogTitle } from "@studio/ui";
import type { AppIdentity } from "../app-identity.ts";
import { DialogForm } from "./dialog-form.tsx";
import { NEW_PASSPHRASE_FIELDS, noRecovery, passphraseProblem } from "./passphrase.ts";

type PassphraseStepProps = {
  app: AppIdentity;
  session: Session;
  actions: StarlingActions;
  onForgotPassphrase: () => void;
  onDone: () => void;
};

/** Sets up the account's passphrase or unlocks it on this device, as the session needs. */
export function PassphraseStep({
  app,
  session,
  actions,
  onForgotPassphrase,
  onDone,
}: PassphraseStepProps) {
  switch (session.kind) {
    case "starting":
      // Right after sign-in, while Starling checks whether the account has a passphrase yet.
      return (
        <DialogPopup>
          <DialogTitle>Signing in…</DialogTitle>
          <DialogDescription>Checking your account.</DialogDescription>
        </DialogPopup>
      );
    case "needs-passphrase":
      return (
        <DialogForm
          title="Set up sync"
          description={`Your passphrase encrypts your ${app.data}: only devices you unlock with it can read what syncs, and the server can't. ${noRecovery(app)}`}
          fields={NEW_PASSPHRASE_FIELDS}
          submitLabel="Start syncing"
          secondaryAction={
            <DialogClose render={<Button intent="secondary" />}>Not now</DialogClose>
          }
          onSubmit={async (values) => {
            const problem = passphraseProblem(values);
            if (problem) return problem;
            await actions.setUpPassphrase(values.passphrase ?? "");
            onDone();
          }}
        />
      );
    case "locked":
      return (
        <DialogForm
          title="Unlock sync"
          description={`Enter your passphrase to sync your ${app.data} on this device.`}
          fields={[
            {
              name: "passphrase",
              label: "Passphrase",
              type: "password",
              autoComplete: "current-password",
            },
          ]}
          submitLabel="Unlock"
          secondaryAction={
            <Button intent="ghost" onClick={onForgotPassphrase}>
              Forgot passphrase?
            </Button>
          }
          onSubmit={async ({ passphrase = "" }) => {
            await actions.unlock(passphrase);
            onDone();
          }}
        />
      );
    case "signed-out":
    case "ended":
    case "unavailable":
    case "syncing":
      // The account panel closes the step once the session needs no passphrase.
      return null;
    default:
      return absurd(session);
  }
}
