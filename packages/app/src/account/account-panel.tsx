import { CaretUpDownIcon } from "@phosphor-icons/react";
import type { Account, Session } from "@byearlybird/starling-client";
import { absurd } from "@studio/utils";
import {
  Button,
  Dialog,
  DialogActions,
  DialogCancel,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  Message,
} from "@byearlybird/ui";
import { useState } from "react";
import type { ReactNode } from "react";
import type { AppIdentity } from "../app-identity";
import { CreateAccountForm } from "./create-account-form";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";
import { NewPasswordFields } from "./new-password-fields";
import { newPasswordProblem } from "./new-password-problem";
import { SignInForm } from "./sign-in-form";
import { useAccount } from "./use-account";

type AccountDialog =
  | { readonly kind: "closed" }
  | { readonly kind: "welcome" }
  | { readonly kind: "sign-in" }
  | { readonly kind: "create-account" }
  | { readonly kind: "change-password" }
  | { readonly kind: "sign-out"; readonly mayLoseChanges: boolean }
  | { readonly kind: "delete-account"; readonly email: string };

const CLOSED: AccountDialog = { kind: "closed" };

const WELCOMED_KEY = "welcomed";

export function WelcomeDialog({ app }: { app: AppIdentity }) {
  const { account, session } = useAccount();
  const [dialog, setDialog] = useState<AccountDialog>(() =>
    localStorage.getItem(WELCOMED_KEY) === "true" ? CLOSED : { kind: "welcome" },
  );
  const open = (next: AccountDialog) => {
    if (dialog.kind === "welcome") localStorage.setItem(WELCOMED_KEY, "true");
    setDialog(next);
  };

  if (dialog.kind === "welcome" && session.kind !== "signed-out") open(CLOSED);

  return <AccountDialogs app={app} account={account} dialog={dialog} onOpen={open} />;
}

export function AccountPanel({ app }: { app: AppIdentity }) {
  const { account, session, isSyncFailing } = useAccount();
  const [dialog, setDialog] = useState<AccountDialog>(CLOSED);

  const confirmSignOut = async () => {
    const mayLoseChanges = await account.hasUnsyncedChanges();
    setDialog({ kind: "sign-out", mayLoseChanges });
  };

  return (
    <section aria-label="Account" className="flex flex-col gap-3">
      <AccountStatus
        app={app}
        session={session}
        onOpen={setDialog}
        onSignOut={() => void confirmSignOut()}
      />
      {session.kind === "signed-in" && isSyncFailing && (
        <Message tone="muted">
          {app.name} hasn&apos;t been able to sync for a while and keeps trying. Your changes are
          saved on this device.
        </Message>
      )}
      <AccountDialogs app={app} account={account} dialog={dialog} onOpen={setDialog} />
    </section>
  );
}

type AccountStatusProps = {
  app: AppIdentity;
  session: Session;
  onOpen: (dialog: AccountDialog) => void;
  onSignOut: () => void;
};

function AccountStatus({ app, session, onOpen, onSignOut }: AccountStatusProps) {
  switch (session.kind) {
    case "signed-out":
      return (
        <PanelMessage
          text={`Create an account to keep your ${app.data} on all your devices.`}
          actions={
            <>
              <Button
                size="sm"
                intent="secondary"
                onClick={() => onOpen({ kind: "create-account" })}
              >
                Create account
              </Button>
              <Button size="sm" intent="ghost" onClick={() => onOpen({ kind: "sign-in" })}>
                Sign in
              </Button>
            </>
          }
        />
      );
    case "ended":
      return (
        <PanelMessage
          text={`You were signed out of ${session.user.email}, so your ${app.data} aren't syncing. They're saved on this device.`}
          actions={
            <>
              <Button size="sm" intent="secondary" onClick={() => onOpen({ kind: "sign-in" })}>
                Sign in
              </Button>
              <Button size="sm" intent="outline-danger" onClick={onSignOut}>
                Remove from this device
              </Button>
            </>
          }
        />
      );
    case "signed-in": {
      const { email } = session.user;
      return (
        <Menu>
          <MenuTrigger
            render={<Button size="sm" intent="secondary" className="min-w-0 justify-between" />}
          >
            <span className="truncate">{email}</span>
            <CaretUpDownIcon />
          </MenuTrigger>
          <MenuPopup side="top">
            <MenuItem onClick={() => onOpen({ kind: "change-password" })}>Change password</MenuItem>
            <MenuItem onClick={onSignOut}>Sign out</MenuItem>
            <MenuSeparator />
            <MenuItem intent="danger" onClick={() => onOpen({ kind: "delete-account", email })}>
              Delete account
            </MenuItem>
          </MenuPopup>
        </Menu>
      );
    }
    default:
      return absurd(session);
  }
}

function PanelMessage({ text, actions }: { text: string; actions: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-text-muted">{text}</p>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

type AccountDialogsProps = {
  app: AppIdentity;
  account: Account;
  dialog: AccountDialog;
  onOpen: (dialog: AccountDialog) => void;
};

function AccountDialogs({ app, account, dialog: current, onOpen }: AccountDialogsProps) {
  const onDone = () => onOpen(CLOSED);

  // Once closed, keep rendering the last step until the dialog's exit animation ends:
  // unmounting its content at the same moment would cut the animation off.
  const [lastOpen, setLastOpen] = useState<AccountDialog>(CLOSED);
  if (current.kind !== "closed" && current !== lastOpen) setLastOpen(current);
  const dialog = current.kind === "closed" ? lastOpen : current;

  const content = (): ReactNode => {
    switch (dialog.kind) {
      case "closed":
        return null;
      case "welcome":
        return (
          <DialogPopup>
            {/* No nudge lines "by" up under the name: each app's first letter sits a different
                distance inside its box. */}
            <div className="mb-8">
              <p className="font-title text-display text-accent">{app.name}</p>
              <p className="text-subhead font-normal text-text-muted">by Early Bird</p>
            </div>
            <DialogTitle>Sign in to sync</DialogTitle>
            <DialogDescription>
              Keep your {app.data} on all your devices. Everything works without an account, and you
              can sign in any time.
            </DialogDescription>
            <DialogActions>
              <DialogCancel>Not now</DialogCancel>
              <Button onClick={() => onOpen({ kind: "sign-in" })}>Sign in</Button>
            </DialogActions>
          </DialogPopup>
        );
      case "sign-in":
        return (
          <SignInForm
            app={app}
            account={account}
            onCreateAccount={() => onOpen({ kind: "create-account" })}
            onSignedIn={onDone}
          />
        );
      case "create-account":
        return (
          <CreateAccountForm
            app={app}
            account={account}
            onSignIn={() => onOpen({ kind: "sign-in" })}
            onCreated={onDone}
          />
        );
      case "change-password":
        return (
          <DialogForm
            title="Change password"
            description="Your other devices are signed out until you sign in on them again. Your recovery code stays the same."
            submitLabel="Change password"
            secondaryAction={<DialogCancel />}
            onSubmit={async (form) => {
              const problem = newPasswordProblem(form);
              if (problem) return problem;
              await account.changeLogin({
                currentPassword: formText(form, "current"),
                password: formText(form, "password"),
              });
              onDone();
            }}
          >
            <DialogFormField
              name="current"
              label="Current password"
              type="password"
              autoComplete="current-password"
            />
            <NewPasswordFields label="New password" />
          </DialogForm>
        );
      case "sign-out":
        return (
          <DialogForm
            title="Sign out?"
            description={
              <>
                Signing out removes your {app.data} from this device; they stay in your account.
                {dialog.mayLoseChanges &&
                  " Some changes here may not have synced yet, and those will be lost."}
              </>
            }
            submitLabel="Sign out and remove"
            intent="danger"
            secondaryAction={<DialogCancel />}
            onSubmit={() => signOutAndReload(account)}
          />
        );
      case "delete-account":
        return (
          <DialogForm
            title="Delete account"
            description={`This deletes your Early Bird account, ${dialog.email}, and everything it synced in every Early Bird app: on the server and on this device, including changes that haven't synced yet. Your other devices are signed out. This can't be undone.`}
            submitLabel="Delete account"
            intent="danger"
            secondaryAction={<DialogCancel />}
            onSubmit={(form) => deleteAccountAndReload(account, formText(form, "password"))}
          >
            <DialogFormField
              name="password"
              label="Password"
              type="password"
              autoComplete="current-password"
            />
          </DialogForm>
        );
      default:
        return absurd(dialog);
    }
  };

  return (
    <Dialog
      open={current.kind !== "closed"}
      onOpenChange={(open) => {
        if (!open) onDone();
      }}
    >
      {content()}
    </Dialog>
  );
}

// The page may still hold what the user wrote in memory, so both reload it once their files are gone.

async function signOutAndReload(account: Account): Promise<void> {
  try {
    await account.signOut();
  } catch (error) {
    // The page already shows them signed out. Reloaded, it shows the account whose files are left.
    console.error("Couldn't remove the account's data from this device", error);
  }
  window.location.reload();
}

async function deleteAccountAndReload(account: Account, password: string): Promise<void> {
  await account.deleteAccount(password);
  window.location.reload();
}
