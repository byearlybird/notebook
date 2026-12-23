import type { AccountActions, AccountSession } from "./use-account";
import { absurd } from "@studio/utils";
import { Button, DialogCancel, DialogDescription, DialogPopup, DialogTitle } from "@byearlybird/ui";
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

export function PassphraseStep({
  app,
  session,
  actions,
  onForgotPassphrase,
  onDone,
}: PassphraseStepProps) {
  switch (session.kind) {
    case "starting":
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
          description={`Your passphrase encrypts what you write in your ${app.data}: only devices you unlock with it can read it. The server can see dates and how things are arranged, but not what they say. ${noRecovery(app)}`}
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
      return null;
    default:
      return absurd(session);
  }
}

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
