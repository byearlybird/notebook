import { CaretUpDownIcon } from "@phosphor-icons/react";
import { absurd } from "@studio/utils";
import { useSyncStatus } from "@byearlybird/starling-react";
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
} from "@studio/ui";
import { useState } from "react";
import type { ReactNode } from "react";
import type { AppIdentity } from "../app-identity";
import { DialogForm, DialogFormField } from "./dialog-form";
import { formText } from "./form-text";
import { noRecovery, newPassphraseProblem } from "./passphrase";
import { NewPassphraseFields, PassphraseStep } from "./passphrase-step";
import { SignInForm } from "./sign-in-form";
import { useAccount } from "./use-account";
import { useSyncProblem } from "./use-sync-problem";
import type { AccountActions, AccountSession } from "./use-account";

/** The dialog the account panel has open. */
type AccountDialog =
  | { readonly kind: "closed" }
  /** The first-launch invitation to sign in; see `WelcomeDialog`. */
  | { readonly kind: "welcome" }
  | { readonly kind: "sign-in" }
  /** Sets up or unlocks the passphrase, whichever the session needs; sign-in goes straight on to it. */
  | { readonly kind: "passphrase" }
  | { readonly kind: "reset-passphrase" }
  | { readonly kind: "change-passphrase" }
  | { readonly kind: "sign-out"; readonly unsynced: "none" | "some" | "unknown" }
  | { readonly kind: "sign-out-failed" }
  /** Confirms deleting the account signed in as `email`, which the user types to go on. */
  | { readonly kind: "delete-account"; readonly email: string };

const CLOSED: AccountDialog = { kind: "closed" };

const WELCOMED_KEY = "welcomed";

/**
 * Shown once, on first launch: the app's name, and an invitation to sign in to
 * sync that leads straight into sign-in. Either answer, or dismissing it,
 * keeps it from showing again.
 */
export function WelcomeDialog({ app }: { app: AppIdentity }) {
  const { session, actions } = useAccount();
  const [dialog, setDialog] = useAccountDialog(session, () =>
    localStorage.getItem(WELCOMED_KEY) === "true" ? CLOSED : { kind: "welcome" },
  );
  const open = (next: AccountDialog) => {
    if (dialog.kind === "welcome") localStorage.setItem(WELCOMED_KEY, "true");
    setDialog(next);
  };

  // Someone already signed in on this device has nothing to be invited to. The
  // session can still be starting on first render, which says nothing yet.
  const welcoming = dialog.kind === "welcome";
  if (welcoming && session.kind !== "signed-out" && session.kind !== "starting") open(CLOSED);
  const shown = welcoming && session.kind === "starting" ? CLOSED : dialog;

  return (
    <AccountDialogs app={app} dialog={shown} session={session} actions={actions} onOpen={open} />
  );
}

/**
 * Who the app syncs as: a way to sign in, the passphrase sync needs on this
 * device, sign-out and deleting the account. The app's data works the same whether or not anyone is
 * signed in. It reads no collections, so it takes no app's client type.
 */
export function AccountPanel({ app }: { app: AppIdentity }) {
  const { space, session, actions } = useAccount();
  const status = useSyncStatus(space);
  const syncProblem = useSyncProblem();
  const [dialog, setDialog] = useAccountDialog(session, CLOSED);

  const confirmSignOut = () => {
    actions.hasUnsyncedChanges().then(
      (unsynced) => setDialog({ kind: "sign-out", unsynced: unsynced ? "some" : "none" }),
      // Signing out stays possible; the dialog warns that changes may be lost instead.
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
      {status.kind === "update-required" && (
        // Only a newer build of the app can sync again: reloading the page loads the same code.
        <p role="status" className="text-caption text-text-muted">
          A newer version of {app.name} is syncing your {app.data}. Update {app.name} to keep
          syncing; your changes are saved on this device.
        </p>
      )}
      {syncProblem?.kind === "record-too-large" && (
        <p role="status" className="text-caption text-text-muted">
          Something in your {app.data} is too large to sync, and later changes wait behind it.
          Shorten your longest entry; your changes are saved on this device.
        </p>
      )}
      {syncProblem?.kind === "failing" && (
        <p role="status" className="text-caption text-text-muted">
          {app.name} hasn&apos;t been able to sync for a while and keeps trying. Your changes are
          saved on this device.
        </p>
      )}
      <AccountDialogs
        app={app}
        dialog={dialog}
        session={session}
        actions={actions}
        onOpen={setDialog}
      />
    </section>
  );
}

/** The open account dialog, which closes the passphrase step once the session needs none. */
function useAccountDialog(session: AccountSession, initial: AccountDialog | (() => AccountDialog)) {
  const [dialog, setDialog] = useState(initial);

  // A session can need no passphrase step after all, such as when this device
  // already holds the key, so the step closes rather than wait for one. Set
  // during render, as React suggests for state that follows a changed value.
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

/** The panel's text and buttons for where the session stands. */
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
          {/* Disabled while the server can't confirm the saved account, which both actions need. */}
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
  actions: AccountActions;
  onOpen: (dialog: AccountDialog) => void;
};

/** The account's one dialog, showing the step `dialog` names. */
function AccountDialogs({ app, dialog: current, session, actions, onOpen }: AccountDialogsProps) {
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
            {/* The wordmark, a step above a page title. No nudge lines "by" up under
                the name: each app's first letter sits a different distance
                inside its box, so any one nudge suits one name and not the rest. */}
            <div className="mb-8">
              <p className="font-serif text-display text-accent">{app.name}</p>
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
            actions={actions}
            onSignedIn={() => onOpen({ kind: "passphrase" })}
          />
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
                    // Shows only while this dialog's host is still mounted: closing
                    // Settings before sign-out fails leaves the failure to the log alone.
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
              // The device reloads once its data is gone, which closes the dialog.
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
