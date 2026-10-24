import type { ClientActions } from "@byearlybird/starling-client";
import { Button } from "@studio/ui";
import { useState } from "react";
import type { ReactNode } from "react";
import type { AppIdentity } from "../app-identity";
import { DialogForm } from "./dialog-form";

type SignInFormProps = {
  app: AppIdentity;
  actions: ClientActions;
  onSignedIn: () => void;
  cancel: ReactNode;
};

/** Signs in with a code sent to an email address, in two steps. */
export function SignInForm({ app, actions, onSignedIn, cancel }: SignInFormProps) {
  const [email, setEmail] = useState<string | null>(null);

  if (email === null) {
    return (
      <DialogForm
        key="email"
        title="Sign in to sync"
        description={`We'll email you a code. Your ${app.data} stay on this device while you sign in.`}
        fields={[{ name: "email", label: "Email", type: "email", autoComplete: "email" }]}
        submitLabel="Send code"
        secondaryAction={cancel}
        onSubmit={async ({ email: address = "" }) => {
          await actions.requestCode(address);
          setEmail(address.trim());
        }}
      />
    );
  }

  return (
    <DialogForm
      key="code"
      title="Check your email"
      description={`Enter the 6-digit code sent to ${email}.`}
      fields={[{ name: "code", label: "Code", type: "code", autoComplete: "one-time-code" }]}
      submitLabel="Sign in"
      secondaryAction={
        <Button intent="ghost" onClick={() => setEmail(null)}>
          Use another email
        </Button>
      }
      onSubmit={async ({ code = "" }) => {
        await actions.verifyCode(email, code);
        onSignedIn();
      }}
    />
  );
}
