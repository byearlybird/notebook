import type { AccountActions, AccountSession } from "./use-account";
import { absurd } from "@studio/utils";
import { Button, DialogCancel, DialogDescription, DialogPopup, DialogTitle } from "@studio/ui";
import type { AppIdentity } from "../app-identity";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";
import { noRecovery, newPassphraseProblem } from "./passphrase";

type PassphraseStepProps = {
  app: AppIdentity;
  session: AccountSession;
  actions: AccountActions;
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
          submitLabel="Start syncing"
          secondaryAction={<DialogCancel>Not now</DialogCancel>}
          onSubmit={async (form) => {
            const problem = newPassphraseProblem(form);
            if (problem) return problem;
            await actions.setUpPassphrase(formText(form, "passphrase"));
            onDone();
          }}
        >
          <NewPassphraseFields />
        </DialogForm>
      );
    case "locked":
      return (
        <DialogForm
          title="Unlock sync"
          description={`Enter your passphrase to sync your ${app.data} on this device.`}
          submitLabel="Unlock"
          secondaryAction={
            <Button intent="ghost" onClick={onForgotPassphrase}>
              Forgot passphrase?
            </Button>
          }
          onSubmit={async (form) => {
            await actions.unlock(formText(form, "passphrase"));
            onDone();
          }}
        >
          <DialogFormField
            name="passphrase"
            label="Passphrase"
            type="password"
            autoComplete="current-password"
          />
        </DialogForm>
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

/** A new passphrase and its repeat, named `passphrase` and `confirmation`, for `newPassphraseProblem`. */
export function NewPassphraseFields({ label = "Passphrase" }: { label?: string }) {
  return (
    <>
      <DialogFormField
        name="passphrase"
        label={label}
        type="password"
        autoComplete="new-password"
      />
      <DialogFormField
        name="confirmation"
        label="Repeat it"
        type="password"
        autoComplete="new-password"
      />
    </>
  );
}
