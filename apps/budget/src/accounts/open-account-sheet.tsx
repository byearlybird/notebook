import { save } from "@studio/app";
import { Button, Field, FieldError, FieldLabel, Input, Sheet } from "@studio/ui";
import { useNavigate } from "@tanstack/react-router";
import { Ok } from "@studio/utils";
import { useState } from "react";
import { openAccount } from "../actions";
import { parseMoney } from "../money";
import { SelectField } from "../page/select-field";
import { useBudgetSpace } from "../queries";
import { ACCOUNT_KINDS, accountKindLabel } from "./account";
import type { AccountKind } from "./account";

/** A new account: its name, kind and what it holds today, which becomes ready to assign. */
export function OpenAccountSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const space = useBudgetSpace();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AccountKind>("checking");
  const [balance, setBalance] = useState("");
  // Left blank, an account starts empty
  const startingBalance = balance.trim() === "" ? Ok(0) : parseMoney(balance, "balance");

  // Each opening starts blank
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName("");
      setKind("checking");
      setBalance("");
    }
  }

  async function submit() {
    if (!startingBalance.ok || name.trim() === "") return;
    onOpenChange(false);
    const account = await openAccount(space, {
      name: name.trim(),
      kind,
      startingBalanceMilli: startingBalance.value,
    });
    await navigate({ to: "/accounts/$accountId", params: { accountId: account.id } });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Open an account"
      footer={
        <Button
          className="flex-1"
          disabled={!startingBalance.ok || name.trim() === ""}
          onClick={() => save(submit())}
        >
          Open account
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={name}
            placeholder="e.g. Everyday checking"
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        <SelectField
          label="Kind"
          options={ACCOUNT_KINDS.map((value) => ({ value, label: accountKindLabel(value) }))}
          value={kind}
          onValueChange={setKind}
        />
        <Field invalid={balance !== "" && !startingBalance.ok}>
          <FieldLabel>Balance today</FieldLabel>
          <Input
            inputMode="decimal"
            value={balance}
            placeholder="0.00"
            onChange={(event) => setBalance(event.currentTarget.value)}
          />
          {balance !== "" && !startingBalance.ok && (
            <FieldError match>Enter an amount, such as 1250 or 84.10.</FieldError>
          )}
        </Field>
      </div>
    </Sheet>
  );
}
