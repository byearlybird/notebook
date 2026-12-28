import type { Account } from "@byearlybird/starling-client";
import { Button, DialogCancel } from "@byearlybird/ui";
import type { AppIdentity } from "../app-identity";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";

type SignInFormProps = {
  app: AppIdentity;
  account: Account;
  onCreateAccount: () => void;
  onSignedIn: () => void;
};

export function SignInForm({ app, account, onCreateAccount, onSignedIn }: SignInFormProps) {
  const { session } = account;
  // A device that still holds an account's data takes no other account's.
  const heldEmail = session.kind === "signed-out" ? undefined : session.user.email;
  return (
    <DialogForm
      title="Sign in to sync"
      description={
        heldEmail === undefined
          ? `Your ${app.data} on this device join the ones in your account.`
          : `Sign in as ${heldEmail} to sync your ${app.data} again.`
      }
      submitLabel="Sign in"
      secondaryAction={
        heldEmail === undefined ? (
          <Button intent="ghost" onClick={onCreateAccount}>
            Create an account
          </Button>
        ) : (
          <DialogCancel />
        )
      }
      onSubmit={async (form) => {
        await account.signIn({
          email: formText(form, "email"),
          password: formText(form, "password"),
        });
        onSignedIn();
      }}
    >
      <DialogFormField
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        defaultValue={heldEmail}
      />
      <DialogFormField
        name="password"
        label="Password"
        description="Forgot it? Ask Early Bird for a reset link, and have your recovery code ready."
        type="password"
        autoComplete="current-password"
      />
    </DialogForm>
  );
}
