import type { ClientActions } from "@byearlybird/starling-client";
import { Button, DialogCancel } from "@studio/ui";
import { useState } from "react";
import type { AppIdentity } from "../app-identity";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";

type SignInFormProps = {
  app: AppIdentity;
  actions: ClientActions;
  onSignedIn: () => void;
};

/** Signs in with a code sent to an email address, in two steps. */
export function SignInForm({ app, actions, onSignedIn }: SignInFormProps) {
  const [email, setEmail] = useState<string | null>(null);

  if (email === null) {
    return (
      <DialogForm
        key="email"
        title="Sign in to sync"
        description={`We'll email you a code. Your ${app.data} stay on this device while you sign in.`}
        submitLabel="Send code"
        secondaryAction={<DialogCancel />}
        onSubmit={async (form) => {
          const address = formText(form, "email");
          await actions.requestCode(address);
          setEmail(address.trim());
        }}
      >
        <DialogFormField name="email" label="Email" type="email" autoComplete="email" />
      </DialogForm>
    );
  }

  return (
    <DialogForm
      key="code"
      title="Check your email"
      description={`Enter the 6-digit code sent to ${email}.`}
      submitLabel="Sign in"
      secondaryAction={
        <Button intent="ghost" onClick={() => setEmail(null)}>
          Use another email
        </Button>
      }
      onSubmit={async (form) => {
        await actions.verifyCode(email, formText(form, "code"));
        onSignedIn();
      }}
    >
      <DialogFormField
        name="code"
        label="Code"
        inputMode="numeric"
        pattern="[0-9]{6}"
        autoComplete="one-time-code"
      />
    </DialogForm>
  );
}
