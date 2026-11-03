import { save, useAtom, useLiveQuery } from "@studio/app";
import { Button, Field, FieldDescription, FieldError, FieldLabel, Input, Sheet } from "@studio/ui";
import { absurd } from "@studio/utils";
import { useState } from "react";
import { openAccount } from "../actions";
import type { Account, AccountID } from "../accounts/account";
import { formatMoney } from "../money";
import { SelectField } from "../page/select-field";
import type { SelectOption } from "../page/select-field";
import { useBudgetSpace } from "../queries";
import { $bankSync, connectBank, disconnectBank, linkBankAccount, syncBank } from "./bank-sync";
import type { BankSync } from "./bank-sync";
import { SIMPLEFIN_CONNECTION } from "./connection";
import type { BankAccount } from "./simplefin";

/** The SimpleFIN connection's access URL, kept current: undefined while it loads, null when there is none. */
function useAccessURL(): string | null | undefined {
  return useLiveQuery(
    useBudgetSpace(),
    async (tx) => (await tx.get("bankConnections", SIMPLEFIN_CONNECTION))?.accessUrl ?? null,
    [],
  );
}

/** Connects SimpleFIN Bridge, links its accounts to the budget's, and syncs. */
export function BankSheet({
  open,
  onOpenChange,
  accounts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: readonly Account[];
}) {
  const accessUrl = useAccessURL();
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Bank sync"
      description="Imports your banks' transactions through SimpleFIN Bridge."
    >
      {accessUrl === null && <Connect />}
      {typeof accessUrl === "string" && <Connected accounts={accounts} />}
    </Sheet>
  );
}

function Connect() {
  const space = useBudgetSpace();
  const [token, setToken] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setConnecting(true);
    setError(null);
    const connected = await connectBank(space, token);
    setConnecting(false);
    if (!connected.ok) setError(connected.error);
  }

  return (
    <div className="flex flex-col gap-5">
      <Field invalid={error !== null}>
        <FieldLabel>Setup token</FieldLabel>
        <Input
          value={token}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setToken(event.currentTarget.value)}
        />
        <FieldDescription>
          Connect your banks at{" "}
          <a
            className="underline"
            href="https://beta-bridge.simplefin.org"
            target="_blank"
            rel="noreferrer"
          >
            SimpleFIN Bridge
          </a>
          , then create a setup token for Budget and paste it here. A token works once.
        </FieldDescription>
        {error !== null && <FieldError match>{error}</FieldError>}
      </Field>
      <Button disabled={connecting || token.trim() === ""} onClick={() => save(connect())}>
        {connecting ? "Connecting…" : "Connect"}
      </Button>
    </div>
  );
}

function Connected({ accounts }: { accounts: readonly Account[] }) {
  const space = useBudgetSpace();
  const sync = useAtom($bankSync);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-text-muted">{syncStatus(sync)}</p>
      {sync.kind === "synced" &&
        sync.set.errors.map((error) => (
          <p key={error} className="text-danger">
            {error}
          </p>
        ))}
      <Button disabled={sync.kind === "syncing"} onClick={() => save(syncBank(space))}>
        {sync.kind === "syncing" ? "Syncing…" : "Sync now"}
      </Button>
      {sync.kind === "synced" &&
        sync.set.accounts.map((bankAccount) => (
          <LinkField key={bankAccount.key} bankAccount={bankAccount} accounts={accounts} />
        ))}
      <Button intent="ghost" onClick={() => save(disconnectBank(space))}>
        Disconnect
      </Button>
    </div>
  );
}

function syncStatus(sync: BankSync): string {
  switch (sync.kind) {
    case "idle":
      return "Sync to fetch your accounts. SimpleFIN Bridge updates about once a day.";
    case "syncing":
      return "Fetching your accounts…";
    case "synced": {
      const { importedCount, matchedCount } = sync.counts;
      if (importedCount === 0) return "Synced. Nothing new.";
      const imported = `${importedCount} new ${importedCount === 1 ? "transaction" : "transactions"}`;
      if (matchedCount === 0) return `Synced. ${imported}, ready for a category.`;
      return `Synced. ${imported}, ${matchedCount} matched with ones you typed.`;
    }
    case "failed":
      return sync.error;
    default:
      return absurd(sync);
  }
}

/** Chosen to open a new budget account from the bank account; never an account's ID, which is a UUID. */
const NEW_ACCOUNT = "new";
/** Chosen to import nothing from the bank account. */
const NOT_IMPORTED = "none";
type LinkChoice = AccountID | typeof NEW_ACCOUNT | typeof NOT_IMPORTED;

/** Which budget account a bank account imports into, if any. */
function LinkField({
  bankAccount,
  accounts,
}: {
  bankAccount: BankAccount;
  accounts: readonly Account[];
}) {
  const space = useBudgetSpace();
  const linked = accounts.find((account) => account.bank?.key === bankAccount.key);
  const options: SelectOption<LinkChoice>[] = [
    { value: NOT_IMPORTED, label: "Don't import" },
    { value: NEW_ACCOUNT, label: "A new account" },
    ...accounts.map((account) => ({ value: account.id, label: account.name })),
  ];

  async function choose(choice: LinkChoice) {
    if (choice === NOT_IMPORTED) return linkBankAccount(space, bankAccount, null);
    if (choice !== NEW_ACCOUNT) return linkBankAccount(space, bankAccount, choice);
    // Opened at the bank's balance, so the two agree from the start
    await openAccount(space, {
      name: bankAccount.name,
      kind: "checking",
      startingBalanceMilli: bankAccount.balanceMilli,
      bank: { key: bankAccount.key, importAfterSec: bankAccount.balanceDateSec },
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <SelectField
        label={`${bankAccount.name} · ${formatMoney(bankAccount.balanceMilli)}`}
        options={options}
        value={linked?.id ?? NOT_IMPORTED}
        onValueChange={(choice) => save(choose(choice))}
      />
      <p className="text-sm text-text-muted">
        {bankAccount.connectionName}
        {bankAccount.currency !== "USD" &&
          ` · In ${bankAccount.currency}, which Budget counts as dollars`}
      </p>
    </div>
  );
}
