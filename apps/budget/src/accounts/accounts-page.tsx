import { BankIcon, PlusIcon, ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { Page, PageCover, PageHeader } from "@studio/app";
import { Button, EmptyState, ListRow, useIsDesktop } from "@studio/ui";
import { cx } from "class-variance-authority";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { BankSheet } from "../bank/bank-sheet";
import { formatMoney } from "../money";
import { SettingsButton } from "../page/settings-button";
import { TableHead } from "../page/table";
import { useEverything } from "../queries";
import { accountBalance } from "../transactions/transaction";
import { accountKindLabel } from "./account";
import type { Account } from "./account";
import { OpenAccountSheet } from "./open-account-sheet";

/** Every account with its balance, each opening its register. */
export function AccountsPage() {
  const everything = useEverything();
  const [opening, setOpening] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const isDesktop = useIsDesktop();

  const transactions = everything?.transactions ?? [];
  const rows = (everything?.accounts ?? []).map((account) => ({
    account,
    ...accountBalance(transactions, account.id),
  }));
  const totalMilli = rows.reduce((total, row) => total + row.balanceMilli, 0);

  const actions = (
    <>
      <Button
        intent="ghost"
        size="icon"
        aria-label="Bank sync"
        aria-haspopup="dialog"
        onClick={() => setBankOpen(true)}
      >
        <ArrowsClockwiseIcon />
      </Button>
      <Button
        intent="ghost"
        size="icon"
        // The desktop sidebar has its own
        className="lg:hidden"
        aria-label="Open an account"
        aria-haspopup="dialog"
        onClick={() => setOpening(true)}
      >
        <PlusIcon />
      </Button>
      <SettingsButton />
    </>
  );

  return (
    <Page
      // Phones have the large title; desktop's header starts at the left edge, as the budget's and a register's do
      cover={isDesktop ? undefined : <PageCover title="Accounts" actions={actions} />}
    >
      {isDesktop && <PageHeader title="Accounts" leading={null} actions={actions} />}
      {everything && rows.length === 0 && (
        <>
          <EmptyState
            icon={BankIcon}
            title="No accounts yet."
            detail="Add each place you keep money: checking, savings, the cash in your wallet."
          />
          <Button className="self-center" onClick={() => setOpening(true)}>
            Open an account
          </Button>
        </>
      )}
      {rows.length > 0 && isDesktop && <AccountTable rows={rows} totalMilli={totalMilli} />}
      {rows.length > 0 && !isDesktop && (
        <div className="flex flex-col">
          {rows.map(({ account, balanceMilli }) => (
            <ListRow
              key={account.id}
              title={
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate">{account.name}</span>
                  <span className="tabular-nums">{formatMoney(balanceMilli)}</span>
                </span>
              }
              detail={
                account.bank
                  ? `${accountKindLabel(account.kind)} · Bank sync`
                  : accountKindLabel(account.kind)
              }
              render={<Link to="/accounts/$accountId" params={{ accountId: account.id }} />}
            />
          ))}
          <p className="flex justify-between pt-3 text-text-muted">
            <span>Total</span>
            <span className="tabular-nums">{formatMoney(totalMilli)}</span>
          </p>
        </div>
      )}
      <OpenAccountSheet open={opening} onOpenChange={setOpening} />
      <BankSheet open={bankOpen} onOpenChange={setBankOpen} accounts={everything?.accounts ?? []} />
    </Page>
  );
}

const TABLE_COLUMNS = "grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_9rem_9rem] items-center gap-4";

type AccountRow = { account: Account; balanceMilli: number; clearedMilli: number };

/** Desktop's accounts: a row each, with a column for each of its parts, and the total. */
function AccountTable({ rows, totalMilli }: { rows: readonly AccountRow[]; totalMilli: number }) {
  return (
    <div className="flex flex-col">
      <TableHead className={TABLE_COLUMNS}>
        <span>Account</span>
        <span>Kind</span>
        <span className="text-end">Cleared</span>
        <span className="text-end">Balance</span>
      </TableHead>
      {rows.map(({ account, balanceMilli, clearedMilli }) => (
        <Link
          key={account.id}
          to="/accounts/$accountId"
          params={{ accountId: account.id }}
          className={cx(
            TABLE_COLUMNS,
            "-mx-2 min-h-11 rounded-content border-b border-border px-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-surface lg:hover:bg-surface",
          )}
        >
          <span className="truncate font-medium">{account.name}</span>
          <span className="truncate text-text-muted">
            {account.bank
              ? `${accountKindLabel(account.kind)} · Bank sync`
              : accountKindLabel(account.kind)}
          </span>
          <span className="text-end text-text-muted tabular-nums">{formatMoney(clearedMilli)}</span>
          <span className={cx("text-end tabular-nums", balanceMilli < 0 && "text-danger")}>
            {formatMoney(balanceMilli)}
          </span>
        </Link>
      ))}
      <div className={cx(TABLE_COLUMNS, "-mx-2 min-h-11 px-2 font-medium")}>
        <span>Total</span>
        <span />
        <span />
        <span className="text-end tabular-nums">{formatMoney(totalMilli)}</span>
      </div>
    </div>
  );
}
