import { ArrowsClockwiseIcon, PlusIcon } from "@phosphor-icons/react";
import { AccountPanel } from "@studio/app";
import { SidebarNav, SidebarNavItem } from "@studio/ui";
import { Link, useLocation } from "@tanstack/react-router";
import { cx } from "class-variance-authority";
import { useState } from "react";
import { ACCOUNT_KINDS, accountKindLabel } from "../accounts/account";
import type { Account, AccountKind } from "../accounts/account";
import { OpenAccountSheet } from "../accounts/open-account-sheet";
import { BUDGET_APP } from "../db";
import { formatMoney } from "../money";
import { useEverything } from "../queries";
import { accountBalance } from "../transactions/transaction";
import { sections } from "./sections";

type AccountRow = { account: Account; balanceMilli: number };

/**
 * Desktop navigation, in place of the tab bar: the sections, then every
 * account by kind with its balance, each opening its register, and the
 * account panel at the foot.
 */
export function Sidebar() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const everything = useEverything();
  const [opening, setOpening] = useState(false);

  const transactions = everything?.transactions ?? [];
  const rows = (everything?.accounts ?? []).map((account) => ({
    account,
    balanceMilli: accountBalance(transactions, account.id).balanceMilli,
  }));

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-border pt-5 pb-6">
      {/* Padded on every side, so the scrolling list doesn't clip the ring around the current item */}
      <SidebarNav className="min-h-0 flex-1 gap-1 overflow-y-auto px-4 py-1">
        {sections.map((section) => (
          <SidebarNavItem
            key={section.to}
            active={pathname === section.to}
            // Exact, or the router marks Accounts current on an account's register too
            render={<Link to={section.to} activeOptions={{ exact: true }} />}
          >
            {section.icon}
            {section.label}
          </SidebarNavItem>
        ))}
        {ACCOUNT_KINDS.map((kind) => (
          <AccountGroup
            key={kind}
            kind={kind}
            rows={rows.filter((row) => row.account.kind === kind)}
            pathname={pathname}
          />
        ))}
        {/* Styled as an item, so it lines up with the rows above it */}
        <SidebarNavItem
          className="mt-4"
          aria-haspopup="dialog"
          render={<button type="button" onClick={() => setOpening(true)} />}
        >
          <PlusIcon />
          Open an account
        </SidebarNavItem>
      </SidebarNav>
      <div className="mx-4 border-t border-border pt-4">
        <AccountPanel app={BUDGET_APP} />
      </div>
      <OpenAccountSheet open={opening} onOpenChange={setOpening} />
    </aside>
  );
}

function AccountGroup({
  kind,
  rows,
  pathname,
}: {
  kind: AccountKind;
  rows: readonly AccountRow[];
  pathname: string;
}) {
  if (rows.length === 0) return null;
  const headingId = `sidebar-${kind}`;
  let totalMilli = 0;
  for (const row of rows) totalMilli += row.balanceMilli;

  return (
    <div role="group" aria-labelledby={headingId} className="mt-4 flex flex-col gap-1">
      <p className="flex justify-between px-3 text-micro text-text-muted uppercase">
        <span id={headingId}>{accountKindLabel(kind)}</span>
        <span className="tabular-nums">{formatMoney(totalMilli)}</span>
      </p>
      {rows.map(({ account, balanceMilli }) => (
        <SidebarNavItem
          key={account.id}
          active={pathname === `/accounts/${account.id}`}
          render={<Link to="/accounts/$accountId" params={{ accountId: account.id }} />}
        >
          <span className="min-w-0 truncate">{account.name}</span>
          {account.bank && (
            <ArrowsClockwiseIcon aria-label="Bank sync" className="size-3.5 shrink-0" />
          )}
          <span className={cx("ms-auto tabular-nums", balanceMilli < 0 && "text-danger")}>
            {formatMoney(balanceMilli)}
          </span>
        </SidebarNavItem>
      ))}
    </div>
  );
}
