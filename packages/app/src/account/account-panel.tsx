import { CaretUpDownIcon } from "@phosphor-icons/react";
import type { SignInActions } from "@byearlybird/starling-client";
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
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";
import { noRecovery, newPassphraseProblem } from "./passphrase";
import { NewPassphraseFields, PassphraseStep } from "./passphrase-step";
import { SignInForm } from "./sign-in-form";
import { useAccount } from "./use-account";
import { useSyncFailing } from "./use-sync-failing";
import type { AccountActions, AccountSession } from "./use-account";

type AccountDialog =
  | { readonly kind: "closed" }
  | { readonly kind: "welcome" }
  | { readonly kind: "sign-in" }
  | { readonly kind: "passphrase" }
  | { readonly kind: "reset-passphrase" }
  | { readonly kind: "change-passphrase" }
  | { readonly kind: "sign-out"; readonly unsynced: "none" | "some" | "unknown" }
  | { readonly kind: "sign-out-failed" }
  | { readonly kind: "delete-account"; readonly email: string };

const CLOSED: AccountDialog = { kind: "closed" };

const WELCOMED_KEY = "welcomed";

export function WelcomeDialog({ app }: { app: AppIdentity }) {
  const { session, signIn, actions } = useAccount();
  const [dialog, setDialog] = useAccountDialog(session, () =>
    localStorage.getItem(WELCOMED_KEY) === "true" ? CLOSED : { kind: "welcome" },
  );
  const open = (next: AccountDialog) => {
    if (dialog.kind === "welcome") localStorage.setItem(WELCOMED_KEY, "true");
    setDialog(next);
  };

  // The session can still be starting on first render, which says nothing yet.
  const welcoming = dialog.kind === "welcome";
  if (welcoming && session.kind !== "signed-out" && session.kind !== "starting") open(CLOSED);
  const shown = welcoming && session.kind === "starting" ? CLOSED : dialog;

  return (
    <AccountDialogs
      app={app}
      dialog={shown}
      session={session}
      signIn={signIn}
      actions={actions}
      onOpen={open}
    />
  );
}

export function AccountPanel({ app }: { app: AppIdentity }) {
  const { session, signIn, actions } = useAccount();
  const syncFailing = useSyncFailing();
  const [dialog, setDialog] = useAccountDialog(session, CLOSED);

  const confirmSignOut = () => {
    actions.hasUnsyncedChanges().then(
      (unsynced) => setDialog({ kind: "sign-out", unsynced: unsynced ? "some" : "none" }),
      (error: unknown) => {
        console.error("Could not check for unsynced changes", error);
        setDialog({ kind: "sign-out", unsynced: "unknown" });
      },
    );
  };

  return (
    <section aria-label="Account" className="flex flex-col gap-3">
      <AccountStatus
        app={app}
        session={session}
        actions={actions}
        onOpen={setDialog}
        onSignOut={confirmSignOut}
      />
      {syncFailing && (
        <Message tone="muted">
          {app.name} hasn&apos;t been able to sync for a while and keeps trying. Your changes are
          saved on this device.
        </Message>
      )}
      <AccountDialogs
        app={app}
        dialog={dialog}
        session={session}
        signIn={signIn}
        actions={actions}
        onOpen={setDialog}
      />
    </section>
  );
}

function useAccountDialog(session: AccountSession, initial: AccountDialog | (() => AccountDialog)) {
  const [dialog, setDialog] = useState(initial);

  // A session can need no passphrase step after all, such as when this device already holds the
  // key.
  const awaitsPassphrase =
    session.kind === "starting" || session.kind === "needs-passphrase" || session.kind === "locked";
  if (dialog.kind === "passphrase" && !awaitsPassphrase) setDialog(CLOSED);

  return [dialog, setDialog] as const;
}

type AccountStatusProps = {
  app: AppIdentity;
  session: AccountSession;
  actions: AccountActions;
  onOpen: (dialog: AccountDialog) => void;
  onSignOut: () => void;
};

function AccountStatus({ app, session, actions, onOpen, onSignOut }: AccountStatusProps) {
  const openDeleteAccount = (email: string) => onOpen({ kind: "delete-account", email });

  switch (session.kind) {
    case "starting":
      return null;
    case "signed-out":
      return (
        <Button size="sm" intent="secondary" onClick={() => onOpen({ kind: "sign-in" })}>
          Sign in to sync
        </Button>
      );
    case "ended": {
      const { email } = session.account;
      return (
        <PanelMessage
          text={`Your session as ${email} ended before some changes synced. Sign in as ${email} to sync them; signing in as anyone else removes them.`}
          actions={
            <>
              <Button size="sm" intent="secondary" onClick={() => onOpen({ kind: "sign-in" })}>
                Sign in
              </Button>
              <Button
                size="sm"
                intent="outline-danger"
                onClick={() => void actions.removeLocalData()}
              >
                Remove them
              </Button>
            </>
          }
        />
      );
    }
    case "needs-passphrase":
      return (
        <PanelMessage
          text={`Signed in as ${session.account.email}. Choose a passphrase to start syncing.`}
          actions={
            <>
              <Button size="sm" onClick={() => onOpen({ kind: "passphrase" })}>
                Set up sync
              </Button>
              <Button size="sm" intent="ghost" onClick={onSignOut}>
                Sign out
              </Button>
              <Button
                size="sm"
                intent="outline-danger"
                onClick={() => openDeleteAccount(session.account.email)}
              >
                Delete account
              </Button>
            </>
          }
        />
      );
    case "locked":
      return (
        <PanelMessage
          text={
            session.resetElsewhere
              ? `Your passphrase was reset on another device, which deleted your synced ${app.data}. Enter the new passphrase to sync again; the ${app.data} on this device will be removed.`
              : `Signed in as ${session.account.email}. Enter your passphrase to sync on this device.`
          }
          actions={
            <>
              <Button size="sm" onClick={() => onOpen({ kind: "passphrase" })}>
                Unlock sync
              </Button>
              <Button size="sm" intent="ghost" onClick={onSignOut}>
                Sign out
              </Button>
              <Button
                size="sm"
                intent="outline-danger"
                onClick={() => openDeleteAccount(session.account.email)}
              >
                Delete account
              </Button>
            </>
          }
        />
      );
    case "unavailable":
      return (
        <PanelMessage text="Connect to the internet to unlock sync. Your changes are saved on this device." />
      );
    case "syncing":
      return (
        <Menu>
          <MenuTrigger
            disabled={!session.confirmed}
            render={<Button size="sm" intent="secondary" className="min-w-0 justify-between" />}
          >
            <span className="truncate">{session.account.email}</span>
            <CaretUpDownIcon />
          </MenuTrigger>
          <MenuPopup side="top">
            <MenuItem onClick={() => onOpen({ kind: "change-passphrase" })}>
              Change passphrase
            </MenuItem>
            <MenuItem onClick={onSignOut}>Sign out</MenuItem>
            <MenuSeparator />
            <MenuItem intent="danger" onClick={() => openDeleteAccount(session.account.email)}>
              Delete account
            </MenuItem>
          </MenuPopup>
        </Menu>
      );
    default:
      return absurd(session);
  }
}

function PanelMessage({ text, actions }: { text: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-text-muted">{text}</p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

type AccountDialogsProps = {
  app: AppIdentity;
  dialog: AccountDialog;
  session: AccountSession;
  signIn: SignInActions;
  actions: AccountActions;
  onOpen: (dialog: AccountDialog) => void;
};

function AccountDialogs({
  app,
  dialog: current,
  session,
  signIn,
  actions,
  onOpen,
}: AccountDialogsProps) {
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
          <SignInForm app={app} signIn={signIn} onSignedIn={() => onOpen({ kind: "passphrase" })} />
        );
      case "passphrase":
        return (
          <PassphraseStep
            app={app}
            session={session}
            actions={actions}
            onForgotPassphrase={() => onOpen({ kind: "reset-passphrase" })}
            onDone={onDone}
          />
        );
      case "reset-passphrase":
        return (
          <DialogForm
            title="Start over"
            description={`Without your passphrase, nothing you synced can be read again. Starting over with a new passphrase deletes all your ${app.data}: on the server, on this device, and on your other devices, including changes that haven't synced yet. This can't be undone.`}
            submitLabel="Delete everything and start over"
            intent="danger"
            secondaryAction={<DialogCancel />}
            onSubmit={async (form) => {
              const problem = newPassphraseProblem(form);
              if (problem) return problem;
              await actions.resetPassphrase(formText(form, "passphrase"));
              onDone();
            }}
          >
            <NewPassphraseFields />
          </DialogForm>
        );
      case "change-passphrase":
        return (
          <DialogForm
            title="Change passphrase"
            description={`Your ${app.data} stay as they are; other devices ask for the new passphrase next time they unlock. ${noRecovery(app)}`}
            submitLabel="Change passphrase"
            secondaryAction={<DialogCancel />}
            onSubmit={async (form) => {
              const problem = newPassphraseProblem(form);
              if (problem) return problem;
              await actions.changePassphrase(
                formText(form, "current"),
                formText(form, "passphrase"),
              );
              onDone();
            }}
          >
            <DialogFormField
              name="current"
              label="Current passphrase"
              type="password"
              autoComplete="current-password"
            />
            <NewPassphraseFields label="New passphrase" />
          </DialogForm>
        );
      case "sign-out":
        return (
          <DialogPopup>
            <DialogTitle>Sign out?</DialogTitle>
            <DialogDescription>
              Signing out removes your {app.data} from this device; they stay in your account.
              {dialog.unsynced === "some" && " Some changes haven't synced yet and will be lost."}
              {dialog.unsynced === "unknown" &&
                " Couldn't check for changes that haven't synced yet; any will be lost."}
            </DialogDescription>
            <DialogActions>
              <DialogCancel />
              <Button
                intent="danger"
                onClick={() => {
                  onDone();
                  actions.signOut().catch((error: unknown) => {
                    console.error("Sign out failed", error);
                    onOpen({ kind: "sign-out-failed" });
                  });
                }}
              >
                Sign out and remove
              </Button>
            </DialogActions>
          </DialogPopup>
        );
      case "sign-out-failed":
        return (
          <DialogPopup>
            <DialogTitle>Couldn't sign out</DialogTitle>
            <DialogDescription>Check your connection and try again.</DialogDescription>
            <DialogActions>
              <DialogCancel>OK</DialogCancel>
            </DialogActions>
          </DialogPopup>
        );
      case "delete-account":
        return (
          <DialogForm
            title="Delete account"
            description={`This deletes your Early Bird account, ${dialog.email}, and everything it synced in every Early Bird app: on the server and on this device, including changes that haven't synced yet. Your other devices are signed out. This can't be undone.`}
            submitLabel="Delete account"
            intent="danger"
            secondaryAction={<DialogCancel />}
            onSubmit={async (form) => {
              if (formText(form, "email").trim().toLowerCase() !== dialog.email)
                return "That isn't this account's email address.";
              await actions.deleteAccount();
            }}
          >
            <DialogFormField
              name="email"
              label="Type your email address to confirm"
              type="email"
              autoComplete="off"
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
