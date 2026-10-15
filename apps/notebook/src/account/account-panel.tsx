import {
  absurd,
  MIN_PASSPHRASE_LENGTH,
  type Session,
  type StarlingActions,
} from "@byearlybird/starling-client";
import { useStarling, useSyncStatus } from "@byearlybird/starling-react";
import { CaretUpDownIcon } from "@phosphor-icons/react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogTitle,
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "@studio/ui";
import { useState, type ReactNode } from "react";
import type { NotebookStarling } from "../db.ts";
import { DialogForm, type FormField } from "./dialog-form.tsx";

/** The dialog the account panel has open. */
type AccountDialog =
  | { readonly kind: "closed" }
  | { readonly kind: "sign-in" }
  /** Sets up or unlocks the passphrase, whichever the session needs; sign-in goes straight on to it. */
  | { readonly kind: "passphrase" }
  | { readonly kind: "reset-passphrase" }
  | { readonly kind: "change-passphrase" }
  | { readonly kind: "sign-out"; readonly unsynced: "none" | "some" | "unknown" };

const CLOSED: AccountDialog = { kind: "closed" };

const NEW_PASSPHRASE: FormField = {
  name: "passphrase",
  label: "Passphrase",
  type: "password",
  autoComplete: "new-password",
};
const CONFIRMATION: FormField = {
  name: "confirmation",
  label: "Repeat it",
  type: "password",
  autoComplete: "new-password",
};
const NEW_PASSPHRASE_FIELDS: readonly FormField[] = [NEW_PASSPHRASE, CONFIRMATION];

const NO_RECOVERY =
  "Nobody can recover it for you: if you forget it, you can only start over, which deletes your synced notes.";

/** Why a new passphrase can't be used, or null when it can. */
function passphraseProblem({ passphrase = "", confirmation = "" }: Record<string, string>) {
  // Counts code points, as Starling does.
  if (Array.from(passphrase).length < MIN_PASSPHRASE_LENGTH) {
    return `A passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`;
  }
  if (passphrase !== confirmation) return "The passphrases don't match";
  return null;
}

/**
 * Who the notebook syncs as, at the foot of the sidebar: a way to sign in, the
 * passphrase sync needs on this device, and sign-out. Notes work the same
 * whether or not anyone is signed in.
 */
export function AccountPanel() {
  const { space, session, actions } = useStarling<NotebookStarling>();
  const status = useSyncStatus(space);
  const [dialog, setDialog] = useState<AccountDialog>(CLOSED);
  const close = () => setDialog(CLOSED);

  // A session can need no passphrase step after all, such as when this device
  // already holds the key, so the step closes rather than wait for one. Set
  // during render, as React suggests for state that follows a changed value.
  const awaitsPassphrase =
    session.kind === "starting" || session.kind === "needs-passphrase" || session.kind === "locked";
  if (dialog.kind === "passphrase" && !awaitsPassphrase) setDialog(CLOSED);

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
    <section aria-label="Account" className="flex flex-col gap-3 border-t border-border pt-4">
      <AccountStatus
        session={session}
        actions={actions}
        onOpen={setDialog}
        onSignOut={confirmSignOut}
      />
      {status.kind === "update-required" && (
        <div role="status" className="flex flex-col gap-2">
          <p className="text-caption text-text-muted">
            A newer version of Notebook is syncing your notes. Reload to keep syncing; your changes
            are saved on this device.
          </p>
          <Button size="sm" intent="secondary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      )}
      <Dialog
        open={dialog.kind !== "closed"}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <AccountDialogBody
          dialog={dialog}
          session={session}
          actions={actions}
          onOpen={setDialog}
          onDone={close}
        />
      </Dialog>
    </section>
  );
}

type AccountStatusProps = {
  session: Session;
  actions: StarlingActions;
  onOpen: (dialog: AccountDialog) => void;
  onSignOut: () => void;
};

/** The panel's text and buttons for where the session stands. */
function AccountStatus({ session, actions, onOpen, onSignOut }: AccountStatusProps) {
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
                intent="ghost-danger"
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
            </>
          }
        />
      );
    case "locked":
      return (
        <PanelMessage
          text={
            session.resetElsewhere
              ? "Your passphrase was reset on another device, which deleted your synced notes. Enter the new passphrase to sync again; the notes on this device will be removed."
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
            render={<Button size="sm" intent="ghost" className="min-w-0 justify-between" />}
          >
            <span className="truncate">{session.account.email}</span>
            <CaretUpDownIcon />
          </MenuTrigger>
          <MenuPopup side="top">
            <MenuItem onClick={() => onOpen({ kind: "change-passphrase" })}>
              Change passphrase
            </MenuItem>
            <MenuItem onClick={onSignOut}>Sign out</MenuItem>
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

type AccountDialogBodyProps = {
  dialog: AccountDialog;
  session: Session;
  actions: StarlingActions;
  onOpen: (dialog: AccountDialog) => void;
  onDone: () => void;
};

function AccountDialogBody({ dialog, session, actions, onOpen, onDone }: AccountDialogBodyProps) {
  const cancel = <DialogClose render={<Button intent="secondary" />}>Cancel</DialogClose>;

  switch (dialog.kind) {
    case "closed":
      return null;
    case "sign-in":
      return (
        <SignInForm
          actions={actions}
          onSignedIn={() => onOpen({ kind: "passphrase" })}
          cancel={cancel}
        />
      );
    case "passphrase":
      return <PassphraseStep session={session} actions={actions} onOpen={onOpen} onDone={onDone} />;
    case "reset-passphrase":
      return (
        <DialogForm
          title="Start over"
          description="Without your passphrase, nothing you synced can be read again. Starting over with a new passphrase deletes all your notes: on the server, on this device, and on your other devices, including changes that haven't synced yet. This can't be undone."
          fields={NEW_PASSPHRASE_FIELDS}
          submitLabel="Delete all notes and start over"
          destructive
          secondaryAction={cancel}
          onSubmit={async (values) => {
            const problem = passphraseProblem(values);
            if (problem) return problem;
            await actions.resetPassphrase(values.passphrase ?? "");
            onDone();
          }}
        />
      );
    case "change-passphrase":
      return (
        <DialogForm
          title="Change passphrase"
          description={`Your notes stay as they are; other devices ask for the new passphrase next time they unlock. ${NO_RECOVERY}`}
          fields={[
            {
              name: "current",
              label: "Current passphrase",
              type: "password",
              autoComplete: "current-password",
            },
            { ...NEW_PASSPHRASE, label: "New passphrase" },
            CONFIRMATION,
          ]}
          submitLabel="Change passphrase"
          secondaryAction={cancel}
          onSubmit={async (values) => {
            const problem = passphraseProblem(values);
            if (problem) return problem;
            await actions.changePassphrase(values.current ?? "", values.passphrase ?? "");
            onDone();
          }}
        />
      );
    case "sign-out":
      return (
        <DialogPopup>
          <DialogTitle>Sign out?</DialogTitle>
          <DialogDescription>
            Signing out removes your notes from this device; they stay in your account.
            {dialog.unsynced === "some" && " Some changes haven't synced yet and will be lost."}
            {dialog.unsynced === "unknown" &&
              " Couldn't check for changes that haven't synced yet; any will be lost."}
          </DialogDescription>
          <div className="flex justify-end gap-3">
            {cancel}
            <Button
              intent="danger"
              onClick={() => {
                onDone();
                actions.signOut().catch((error: unknown) => {
                  console.error("Sign out failed", error);
                  window.alert("Couldn't sign out. Check your connection and try again.");
                });
              }}
            >
              Sign out and remove
            </Button>
          </div>
        </DialogPopup>
      );
    default:
      return absurd(dialog);
  }
}

type PassphraseStepProps = {
  session: Session;
  actions: StarlingActions;
  onOpen: (dialog: AccountDialog) => void;
  onDone: () => void;
};

/** Sets up the account's passphrase or unlocks it on this device, as the session needs. */
function PassphraseStep({ session, actions, onOpen, onDone }: PassphraseStepProps) {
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
          description={`Your passphrase encrypts your notes: only devices you unlock with it can read what syncs, and the server can't. ${NO_RECOVERY}`}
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
          description="Enter your passphrase to sync your notes on this device."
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
            <Button intent="ghost" onClick={() => onOpen({ kind: "reset-passphrase" })}>
              Forgot passphrase?
            </Button>
          }
          onSubmit={async ({ passphrase = "" }) => {
            await actions.unlock(passphrase);
            onDone();
          }}
        />
      );
    default:
      // The account panel closes the step once the session needs no passphrase.
      return null;
  }
}

type SignInFormProps = {
  actions: StarlingActions;
  onSignedIn: () => void;
  cancel: ReactNode;
};

/** Signs in with a code sent to an email address, in two steps. */
function SignInForm({ actions, onSignedIn, cancel }: SignInFormProps) {
  const [email, setEmail] = useState<string | null>(null);

  if (email === null) {
    return (
      <DialogForm
        key="email"
        title="Sign in to sync"
        description="We'll email you a code. Your notes stay on this device while you sign in."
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
