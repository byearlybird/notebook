import { createAccountKey } from "@byearlybird/starling-client";
import type { Account, NewAccount } from "@byearlybird/starling-client";
import { Button, Checkbox } from "@byearlybird/ui";
import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { copyText } from "@studio/utils";
import { useState } from "react";
import type { AppIdentity } from "../app-identity";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";
import { NewPasswordFields } from "./new-password-fields";
import { newPasswordProblem } from "./new-password-problem";

type CreateAccountFormProps = {
  app: AppIdentity;
  account: Account;
  onSignIn: () => void;
  onCreated: () => void;
};

export function CreateAccountForm({ app, account, onSignIn, onCreated }: CreateAccountFormProps) {
  // Made on this device, and sent only once its recovery code is saved, so no account has a code
  // its user never saw.
  const [made, setMade] = useState<{ email: string; newAccount: NewAccount } | null>(null);

  if (made === null) {
    return (
      <DialogForm
        key="login"
        title="Create an account"
        description={`Your password encrypts what you write in your ${app.data}. The server can see dates and how things are arranged, but not what they say.`}
        submitLabel="Continue"
        secondaryAction={
          <Button intent="ghost" onClick={onSignIn}>
            I have an account
          </Button>
        }
        onSubmit={async (form) => {
          const problem = newPasswordProblem(form);
          if (problem) return problem;
          const email = formText(form, "email");
          const password = formText(form, "password");
          setMade({ email, newAccount: await createAccountKey({ email, password }) });
        }}
      >
        <DialogFormField name="email" label="Email" type="email" autoComplete="email" />
        <NewPasswordFields />
      </DialogForm>
    );
  }

  const { email, newAccount } = made;
  return (
    <DialogForm
      key="recovery-code"
      title="Save your recovery code"
      description={`If you forget your password, this code is the only way to get your ${app.data} back. Keep it somewhere safe: you won't see it again.`}
      submitLabel="Create account"
      secondaryAction={
        <Button intent="ghost" onClick={() => setMade(null)}>
          Back
        </Button>
      }
      onSubmit={async () => {
        await account.signUp(email, newAccount);
        onCreated();
      }}
    >
      <RecoveryCode code={newAccount.recoveryCode} />
      <label className="flex items-center gap-3 text-label">
        <Checkbox name="saved" required />
        I've saved my recovery code
      </label>
    </DialogForm>
  );
}

function RecoveryCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void copyText(code).then(setCopied);
  return (
    <div className="flex flex-col gap-2">
      <code className="rounded-lg border border-border p-4 text-center text-balance select-all">
        {code}
      </code>
      <Button intent="secondary" size="sm" className="self-start" onClick={copy}>
        {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
