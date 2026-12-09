import { platform } from "#platform";
import {
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
} from "@studio/ui";
import { useState } from "react";
import { notebookServer } from "../client";
import {
  useCalendarAccountActions,
  useNotebookQuery,
  useNotebookTarget,
} from "../entries/use-notebook";
import {
  CALENDAR_PROVIDERS,
  describeError,
  discoverCalendars,
  PROVIDER_NAMES,
  sendThroughServer,
} from "./caldav";
import type { CalendarProvider } from "./caldav";
import type { CalendarAccount } from "./calendar-account";
import { useCalendarErrors } from "./calendar-store";

/** Where each provider explains making an app password. */
const APP_PASSWORD_HELP: Record<CalendarProvider, string> = {
  icloud: "https://support.apple.com/en-us/102654",
  fastmail: "https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords",
};

/**
 * Settings' calendars: the linked iCloud and Fastmail accounts, a switch for
 * each of their calendars, and a form to link another. An account syncs, so
 * it's linked once for every device, which needs one signed in.
 */
export function CalendarPanel() {
  const target = useNotebookTarget();
  if (target.kind === "local") {
    return (
      <p className="text-label text-text-muted">
        Set up sync to show the events from an iCloud or Fastmail calendar beside your days.
      </p>
    );
  }
  return <LinkedAccounts />;
}

function LinkedAccounts() {
  const accounts = useNotebookQuery("calendarAccounts", []);
  const errors = useCalendarErrors();
  const [adding, setAdding] = useState(false);
  if (accounts === undefined) return null;

  return (
    <div className="flex flex-col gap-5">
      {accounts.length === 0 && (
        <p className="text-label text-text-muted">
          Show the events from your iCloud or Fastmail calendars beside your days. They're read
          through Notebook's server, which keeps none of them.
        </p>
      )}
      {accounts.map((account) => (
        <AccountCalendars key={account.id} account={account} error={errors.get(account.id)} />
      ))}
      {adding || accounts.length === 0 ? (
        <AddAccount linked={accounts} onAdded={() => setAdding(false)} />
      ) : (
        <Button intent="secondary" size="sm" className="self-start" onClick={() => setAdding(true)}>
          Add an account
        </Button>
      )}
    </div>
  );
}

function AccountCalendars({ account, error }: { account: CalendarAccount; error?: string }) {
  const { removeCalendarAccount, setCalendarShown } = useCalendarAccountActions();
  const calendars = account.calendars.toSorted((a, b) => a.title.localeCompare(b.title));
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-caption text-text-muted">
          {PROVIDER_NAMES[account.provider]} · {account.username}
        </h3>
        <Button intent="ghost" size="sm" onClick={() => void removeCalendarAccount(account.id)}>
          Remove
        </Button>
      </div>
      {error !== undefined && <p className="text-caption text-danger">{error}</p>}
      {calendars.length === 0 ? (
        <p className="text-label text-text-muted">This account has no calendars with events.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {calendars.map((calendar) => (
            <li key={calendar.url}>
              <label className="flex items-center justify-between gap-3 text-label">
                <span className="min-w-0 truncate">{calendar.title}</span>
                <Switch
                  checked={calendar.shown}
                  onCheckedChange={(shown) =>
                    void setCalendarShown(account.id, calendar.url, shown)
                  }
                />
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Linking =
  | { readonly kind: "editing" }
  | { readonly kind: "linking" }
  | { readonly kind: "failed"; readonly error: string };

function AddAccount({
  linked,
  onAdded,
}: {
  linked: readonly CalendarAccount[];
  onAdded: () => void;
}) {
  const { addCalendarAccount } = useCalendarAccountActions();
  const [provider, setProvider] = useState<CalendarProvider>("icloud");
  const [username, setUsername] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [linking, setLinking] = useState<Linking>({ kind: "editing" });
  const name = PROVIDER_NAMES[provider];

  async function link() {
    const credentials = { username: username.trim(), appPassword: appPassword.trim() };
    const sameAccount = (account: CalendarAccount) =>
      account.provider === provider &&
      account.username.toLowerCase() === credentials.username.toLowerCase();
    // Each copy would read every event, showing it twice
    if (linked.some(sameAccount)) {
      setLinking({ kind: "failed", error: `This ${name} account is already linked.` });
      return;
    }
    setLinking({ kind: "linking" });
    const discovery = await discoverCalendars(
      sendThroughServer(credentials, notebookServer),
      provider,
    );
    if (!discovery.ok) {
      // describeError's advice for a wrong password is for an account already linked
      const error =
        discovery.error.kind === "wrong-password"
          ? `${name} didn't accept this email and app password.`
          : describeError(discovery.error, provider);
      setLinking({ kind: "failed", error });
      return;
    }
    try {
      await addCalendarAccount({ provider, ...credentials }, discovery.value);
    } catch (error) {
      console.error("Couldn't save the calendar account", error);
      setLinking({ kind: "failed", error: "Couldn't save the account. Try again." });
      return;
    }
    onAdded();
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void link();
      }}
    >
      <SegmentedControl
        aria-label="Provider"
        intent="secondary"
        size="sm"
        value={provider}
        onValueChange={(value) =>
          setProvider(CALENDAR_PROVIDERS.find((known) => known === value) ?? "icloud")
        }
      >
        {CALENDAR_PROVIDERS.map((known) => (
          <SegmentedControlItem key={known} value={known} className="flex-1">
            {PROVIDER_NAMES[known]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <Field>
        <FieldLabel>{provider === "icloud" ? "Apple Account email" : "Fastmail email"}</FieldLabel>
        <Input
          type="email"
          autoComplete="username"
          required
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel>App password</FieldLabel>
        <Input
          type="password"
          autoComplete="off"
          required
          value={appPassword}
          onChange={(event) => setAppPassword(event.target.value)}
        />
        <FieldDescription>
          Not your {name} password: one made for Notebook alone, which you can revoke.{" "}
          <button
            type="button"
            className="text-info underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            onClick={() => void platform.openUrl(APP_PASSWORD_HELP[provider])}
          >
            How to make one
          </button>
        </FieldDescription>
      </Field>
      {linking.kind === "failed" && <p className="text-caption text-danger">{linking.error}</p>}
      <Button type="submit" size="sm" className="self-start" disabled={linking.kind === "linking"}>
        {linking.kind === "linking" ? "Connecting…" : `Connect ${name}`}
      </Button>
    </form>
  );
}
