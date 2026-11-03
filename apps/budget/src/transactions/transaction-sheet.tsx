import { save } from "@studio/app";
import {
  Button,
  Checkbox,
  Field,
  FieldError,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Sheet,
} from "@studio/ui";
import { absurd, localDayKey, parseDayKey } from "@studio/utils";
import type { DayKey } from "@studio/utils";
import { useState } from "react";
import type { AccountID } from "../accounts/account";
import type { Category, CategoryID } from "../categories/category";
import { formatMoney, formatMoneyInput, parseMoney } from "../money";
import { SelectField } from "../page/select-field";
import type { SelectOption } from "../page/select-field";
import { ensurePayee } from "../actions";
import type { BudgetTx } from "../actions";
import { undoMatch } from "../bank/bank-sync";
import { payeeLabel } from "../payees/payee";
import type { Payee, PayeeID } from "../payees/payee";
import { PayeeField } from "../payees/payee-field";
import type { PayeeChoice } from "../payees/payee-field";
import { useBudgetSpace } from "../queries";
import { linesLabel, transactionAmount } from "./transaction";
import type { Line, Transaction } from "./transaction";

/** Stands for "no category" in the category select, whose values are strings. Category IDs are UUIDs, so it never clashes. */
const READY_TO_ASSIGN = "ready-to-assign";

type Direction = "out" | "in";

type Draft = {
  direction: Direction;
  /** The amount as typed, without a sign: the direction gives it one */
  amount: string;
  payee: PayeeChoice;
  categoryId: CategoryID | typeof READY_TO_ASSIGN;
  date: string;
  cleared: boolean;
  memo: string;
};

/**
 * A new transaction, or one to change or delete. A split transaction's lines
 * show but can't be changed here yet; its other fields can.
 */
export function TransactionSheet({
  accountId,
  categories,
  payees,
  transaction,
  open,
  onOpenChange,
}: {
  accountId: AccountID;
  categories: readonly Category[];
  /** Every payee, A to Z */
  payees: readonly Payee[];
  transaction: Transaction | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const space = useBudgetSpace();
  const [draft, setDraft] = useState<Draft>(() => draftOf(transaction, payees));
  const isSplit = (transaction?.lines.length ?? 0) > 1;
  const payeesById = new Map(payees.map((payee) => [payee.id, payee]));
  const amount = parseMoney(draft.amount, "amount");
  const date = parseDayKey(draft.date, "date");
  const canSave = (isSplit || amount.ok) && date.ok;

  function linesOfDraft(): Line[] | undefined {
    if (isSplit || !amount.ok) return undefined;
    const magnitude = Math.abs(amount.value);
    return [
      {
        categoryId: draft.categoryId === READY_TO_ASSIGN ? null : draft.categoryId,
        amountMilli: draft.direction === "out" ? -magnitude : magnitude,
      },
    ];
  }

  function submit() {
    if (!date.ok) return;
    save(write(date.value));
    onOpenChange(false);
  }

  /** In one transaction, so a new payee and the transaction naming it are written together. */
  function write(day: DayKey) {
    const lines = linesOfDraft();
    return space.transaction(async (tx) => {
      const fields = {
        date: day,
        payeeId: await payeeIdOf(tx, draft.payee),
        memo: draft.memo.trim(),
        cleared: draft.cleared,
      };
      if (!transaction) {
        if (lines) await tx.insert("transactions", { accountId, ...fields, lines });
        return;
      }
      // Only the fields that changed, so an edit here never undoes another device's to the rest
      const changes: Partial<Transaction> = {
        ...(fields.date !== transaction.date && { date: fields.date }),
        ...(fields.payeeId !== (transaction.payeeId ?? null) && { payeeId: fields.payeeId }),
        ...(fields.memo !== transaction.memo && { memo: fields.memo }),
        ...(fields.cleared !== transaction.cleared && { cleared: fields.cleared }),
        ...(lines && JSON.stringify(lines) !== JSON.stringify(transaction.lines) && { lines }),
      };
      if (Object.keys(changes).length > 0) await tx.update("transactions", transaction.id, changes);
    });
  }

  const categoryOptions: SelectOption<Draft["categoryId"]>[] = [
    { value: READY_TO_ASSIGN, label: "Ready to assign" },
    ...categories
      .filter((category) => !category.hidden || category.id === draft.categoryId)
      .map((category) => ({ value: category.id, label: category.name })),
  ];

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={transaction ? "Transaction" : "Add a transaction"}
      footer={
        <>
          {transaction && (
            <Button
              intent="ghost-danger"
              onClick={() => {
                save(space.delete("transactions", transaction.id));
                onOpenChange(false);
              }}
            >
              Delete
            </Button>
          )}
          <Button className="flex-1" disabled={!canSave} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {transaction?.imported?.typed && (
          <div className="flex flex-col items-start gap-2 rounded-content bg-surface-hover p-3">
            <span className="text-caption text-text-muted">
              From your bank, matched with “{payeeLabel(transaction.imported.typed, payeesById)}”,
              which you typed for {transaction.imported.typed.date}.
            </span>
            <Button
              intent="ghost"
              size="sm"
              onClick={() => {
                save(undoMatch(space, transaction.id));
                onOpenChange(false);
              }}
            >
              Undo match
            </Button>
          </div>
        )}
        {isSplit && transaction ? (
          <div className="flex flex-col gap-1 rounded-content bg-surface-hover p-3">
            <span className="font-medium tabular-nums">
              {formatMoney(transactionAmount(transaction))}
            </span>
            <span className="text-caption text-text-muted">
              {linesLabel(transaction, categories)}
            </span>
          </div>
        ) : (
          <>
            <SegmentedControl
              aria-label="Direction"
              value={draft.direction}
              onValueChange={(value) => {
                if (value === "out" || value === "in") setDraft({ ...draft, direction: value });
              }}
            >
              <SegmentedControlItem value="out">Spent</SegmentedControlItem>
              <SegmentedControlItem value="in">Received</SegmentedControlItem>
            </SegmentedControl>
            <Field invalid={draft.amount !== "" && !amount.ok}>
              <FieldLabel>Amount</FieldLabel>
              <Input
                inputMode="decimal"
                value={draft.amount}
                placeholder="0.00"
                onChange={(event) => setDraft({ ...draft, amount: event.currentTarget.value })}
              />
              {draft.amount !== "" && !amount.ok && (
                <FieldError match>Enter an amount, such as 42.18.</FieldError>
              )}
            </Field>
            <SelectField
              label="Category"
              options={categoryOptions}
              value={draft.categoryId}
              onValueChange={(categoryId) => setDraft({ ...draft, categoryId })}
            />
          </>
        )}
        <PayeeField
          payees={payees}
          value={draft.payee}
          onValueChange={(payee) => setDraft({ ...draft, payee })}
        />
        <Field invalid={!date.ok}>
          <FieldLabel>Date</FieldLabel>
          <Input
            type="date"
            value={draft.date}
            onChange={(event) => setDraft({ ...draft, date: event.currentTarget.value })}
          />
        </Field>
        <label className="flex items-center gap-3">
          <Checkbox
            checked={draft.cleared}
            onCheckedChange={(cleared) => setDraft({ ...draft, cleared })}
          />
          <span>Cleared: the bank has it too</span>
        </label>
        <Field>
          <FieldLabel>Memo</FieldLabel>
          <Input
            value={draft.memo}
            placeholder="Optional"
            onChange={(event) => setDraft({ ...draft, memo: event.currentTarget.value })}
          />
        </Field>
      </div>
    </Sheet>
  );
}

/**
 * The payee a draft starts with. One recorded before payees existed starts
 * with its text as a new payee, so saving it gives it one.
 */
function payeeChoiceOf(transaction: Transaction, payees: readonly Payee[]): PayeeChoice {
  const payee = payees.find((candidate) => candidate.id === transaction.payeeId);
  if (payee) return { kind: "item", item: payee };
  if (!transaction.payeeId && transaction.payee.trim() !== "") {
    return { kind: "new", label: transaction.payee.trim() };
  }
  return null;
}

async function payeeIdOf(tx: BudgetTx, choice: PayeeChoice): Promise<PayeeID | null> {
  if (choice === null) return null;
  switch (choice.kind) {
    case "item":
      return choice.item.id;
    case "new":
      return ensurePayee(tx, choice.label);
    default:
      return absurd(choice);
  }
}

function draftOf(transaction: Transaction | undefined, payees: readonly Payee[]): Draft {
  if (!transaction) {
    return {
      direction: "out",
      amount: "",
      payee: null,
      categoryId: READY_TO_ASSIGN,
      date: localDayKey(new Date()),
      cleared: false,
      memo: "",
    };
  }
  const amountMilli = transactionAmount(transaction);
  return {
    direction: amountMilli > 0 ? "in" : "out",
    amount: formatMoneyInput(Math.abs(amountMilli)),
    payee: payeeChoiceOf(transaction, payees),
    categoryId: transaction.lines[0]?.categoryId ?? READY_TO_ASSIGN,
    date: transaction.date,
    cleared: transaction.cleared,
    memo: transaction.memo,
  };
}
