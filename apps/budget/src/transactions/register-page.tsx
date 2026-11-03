import { CheckCircleIcon, CircleDashedIcon, PlusIcon } from "@phosphor-icons/react";
import { BackButton, Page, PageHeader } from "@studio/app";
import { Button, EmptyState, useIsDesktop } from "@studio/ui";
import { formatCalendarDate, formatRelativeDay, localDayFromKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { cva, cx } from "class-variance-authority";
import { useState } from "react";
import type { AccountID } from "../accounts/account";
import type { Category } from "../categories/category";
import { payeeLabel } from "../payees/payee";
import type { Payee, PayeeID } from "../payees/payee";
import { formatMoney } from "../money";
import { useRegister } from "../queries";
import { accountBalance, compareTransactions, linesLabel, transactionAmount } from "./transaction";
import type { Transaction, TransactionID } from "./transaction";
import { TransactionSheet } from "./transaction-sheet";
import { TableHead, TableRow } from "../page/table";

type Editing = { kind: "closed" } | { kind: "new" } | { kind: "edit"; id: TransactionID };

/** One account's transactions, newest first, with its balance at the top: under their days on phones, in a table on desktop. */
export function RegisterPage({ accountId }: { accountId: AccountID }) {
  const register = useRegister(accountId);
  // Desktop lists the accounts in the sidebar, so there is nothing to go back to
  const isDesktop = useIsDesktop();
  const backButton = isDesktop ? undefined : <BackButton fallbackHref="/accounts" />;
  const [editing, setEditing] = useState<Editing>({ kind: "closed" });

  if (register === undefined) return null;
  if (register === null) {
    return (
      <Page>
        <PageHeader leading={backButton} />
        <EmptyState
          icon={CircleDashedIcon}
          title="This account is gone."
          detail="It may have been removed on another device."
        />
      </Page>
    );
  }

  const { account, categories, payees, transactions } = register;
  const payeesById = new Map(payees.map((payee) => [payee.id, payee]));
  const { balanceMilli, clearedMilli } = accountBalance(transactions, account.id);
  const editingTransaction =
    editing.kind === "edit"
      ? transactions.find((transaction) => transaction.id === editing.id)
      : undefined;

  const open = (id: TransactionID) => setEditing({ kind: "edit", id });

  return (
    <Page className="lg:max-w-none">
      <PageHeader
        title={account.name}
        leading={backButton}
        actions={
          <Button
            intent="ghost"
            size="icon"
            aria-label="Add a transaction"
            aria-haspopup="dialog"
            onClick={() => setEditing({ kind: "new" })}
          >
            <PlusIcon />
          </Button>
        }
      >
        <p className="flex gap-4 text-text-muted">
          <span>
            Balance{" "}
            <span className="font-medium text-text tabular-nums">{formatMoney(balanceMilli)}</span>
          </span>
          <span className="tabular-nums">Cleared {formatMoney(clearedMilli)}</span>
        </p>
      </PageHeader>

      {/* Phones list by day; desktop has the room for a column each */}
      {isDesktop ? (
        <RegisterTable
          transactions={transactions}
          categories={categories}
          payees={payeesById}
          onOpen={open}
        />
      ) : (
        byDay(transactions).map(({ day, transactions: onDay }) => (
          <section key={day} className="flex flex-col">
            <h2 className="border-b border-border py-1 text-micro text-text-muted uppercase">
              {dayLabel(day)}
            </h2>
            {onDay.map((transaction) => (
              <TransactionRow
                key={transaction.id}
                transaction={transaction}
                categories={categories}
                payees={payeesById}
                onOpen={() => open(transaction.id)}
              />
            ))}
          </section>
        ))
      )}

      <TransactionSheet
        // A new sheet for each transaction, so each opening starts from it as it is now
        key={editing.kind === "edit" ? editing.id : editing.kind}
        accountId={account.id}
        categories={categories}
        payees={payees}
        transaction={editingTransaction}
        open={editing.kind === "new" || editingTransaction !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing({ kind: "closed" });
        }}
      />
    </Page>
  );
}

function byDay(
  transactions: readonly Transaction[],
): { day: DayKey; transactions: Transaction[] }[] {
  const days: { day: DayKey; transactions: Transaction[] }[] = [];
  for (const transaction of transactions.toSorted(compareTransactions)) {
    const last = days.at(-1);
    if (last?.day === transaction.date) last.transactions.push(transaction);
    else days.push({ day: transaction.date, transactions: [transaction] });
  }
  return days;
}

function dayLabel(day: DayKey): string {
  const date = localDayFromKey(day);
  return (
    formatRelativeDay(date) ??
    date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
  );
}

const amountVariants = cva("font-medium tabular-nums", {
  variants: { direction: { in: "text-success", out: "text-text" } },
});

function ClearedIcon({ cleared }: { cleared: boolean }) {
  return cleared ? (
    <CheckCircleIcon className="size-5 text-text-muted" aria-label="Cleared" />
  ) : (
    <CircleDashedIcon className="size-5 text-accent" aria-label="Not cleared" />
  );
}

const TABLE_COLUMNS =
  "grid grid-cols-[1.25rem_7rem_minmax(0,3fr)_minmax(0,3fr)_minmax(0,2fr)_7rem_7rem] items-center gap-4";

/** Every transaction, newest first, a row each with a column for each of its parts. */
function RegisterTable({
  transactions,
  categories,
  payees,
  onOpen,
}: {
  transactions: readonly Transaction[];
  categories: readonly Category[];
  payees: ReadonlyMap<PayeeID, Payee>;
  onOpen: (id: TransactionID) => void;
}) {
  return (
    <div className="flex flex-col">
      <TableHead className={TABLE_COLUMNS}>
        <span />
        <span>Date</span>
        <span>Payee</span>
        <span>Category</span>
        <span>Memo</span>
        <span className="text-end">Outflow</span>
        <span className="text-end">Inflow</span>
      </TableHead>
      {transactions.toSorted(compareTransactions).map((transaction) => {
        const amountMilli = transactionAmount(transaction);
        return (
          <TableRow
            key={transaction.id}
            aria-haspopup="dialog"
            className={cx(TABLE_COLUMNS, "min-h-11")}
            onClick={() => onOpen(transaction.id)}
          >
            <ClearedIcon cleared={transaction.cleared} />
            <span className="text-text-muted tabular-nums">
              {formatCalendarDate(localDayFromKey(transaction.date))}
            </span>
            <span className="truncate">{payeeLabel(transaction, payees)}</span>
            <span className="truncate text-text-muted">{linesLabel(transaction, categories)}</span>
            <span className="truncate text-text-muted">{transaction.memo}</span>
            <span className="text-end tabular-nums">
              {amountMilli < 0 && formatMoney(-amountMilli)}
            </span>
            <span className="text-end text-success tabular-nums">
              {amountMilli > 0 && formatMoney(amountMilli)}
            </span>
          </TableRow>
        );
      })}
    </div>
  );
}

function TransactionRow({
  transaction,
  categories,
  payees,
  onOpen,
}: {
  transaction: Transaction;
  categories: readonly Category[];
  payees: ReadonlyMap<PayeeID, Payee>;
  onOpen: () => void;
}) {
  const amountMilli = transactionAmount(transaction);
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="grid min-h-14 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-border py-1.5 text-start outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring active:bg-surface"
      onClick={onOpen}
    >
      <ClearedIcon cleared={transaction.cleared} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{payeeLabel(transaction, payees)}</span>
        <span className="truncate text-caption text-text-muted">
          {linesLabel(transaction, categories)}
        </span>
      </span>
      <span className={amountVariants({ direction: amountMilli > 0 ? "in" : "out" })}>
        {amountMilli > 0 ? "+" : ""}
        {formatMoney(amountMilli)}
      </span>
    </button>
  );
}
