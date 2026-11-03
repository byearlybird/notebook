import { CaretLeftIcon, CaretRightIcon, PlusIcon, WalletIcon } from "@phosphor-icons/react";
import { Page, PageCover, save } from "@studio/app";
import { Button, Card, EmptyState, InputDialog } from "@studio/ui";
import { useNavigate } from "@tanstack/react-router";
import { cva, cx } from "class-variance-authority";
import { useMemo, useState } from "react";
import { horizonLabel, horizonOf, HORIZONS } from "../categories/category";
import type { CategoryID, Horizon } from "../categories/category";
import { formatMoney } from "../money";
import { addMonth, currentMonth, formatMonth, formatMonthName } from "../month";
import type { MonthKey } from "../month";
import { SettingsButton } from "../page/settings-button";
import { TableHead, TableRow } from "../page/table";
import { useBudgetSpace, useEverything } from "../queries";
import { AvailableAmount } from "./available-amount";
import { budgetMonth } from "./budget";
import type { CategoryMonth, MonthBudget } from "./budget";
import { CategorySheet } from "./category-sheet";
import { shareLeft, spendingLabel, spendingOf } from "./spending";
import type { Spending } from "./spending";

/** A month of the budget: what's ready to assign, then each category For now and For later, with how its spending is going. */
export function BudgetPage({ month }: { month: MonthKey }) {
  const space = useBudgetSpace();
  const navigate = useNavigate();
  const everything = useEverything();
  const budget = useMemo(() => everything && budgetMonth(month, everything), [everything, month]);
  const [openCategoryId, setOpenCategoryId] = useState<CategoryID | null>(null);
  const [newCategoryIn, setNewCategoryIn] = useState<Horizon | null>(null);

  const openRow = budget?.categories.find((row) => row.category.id === openCategoryId);

  return (
    <Page
      className="lg:max-w-none"
      cover={
        <>
          {/* Contents, so the cover's bar still sticks to the page rather than to this wrapper */}
          <div className="contents lg:hidden">
            <PageCover title="Budget" actions={<SettingsButton />} />
          </div>
          <MonthBar month={month} />
        </>
      }
    >
      <MonthSwitcher month={month} className="flex items-center justify-between lg:hidden" />
      {everything && everything.accounts.length === 0 && (
        <>
          <EmptyState
            icon={WalletIcon}
            title="Nothing to budget yet."
            detail="Open an account with what it holds today, and that money is ready to assign."
          />
          <Button className="self-center" onClick={() => void navigate({ to: "/accounts" })}>
            Open an account
          </Button>
        </>
      )}
      {budget && everything && everything.accounts.length > 0 && (
        // Phones put the month above its categories; desktop keeps it in a column beside them
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start lg:gap-x-8">
          <aside aria-label="Month" className="lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1">
            <MonthCard budget={budget} />
          </aside>
          <div className="flex flex-col lg:col-start-1 lg:row-start-1">
            <TableHead className={ROW_COLUMNS}>
              <span>Category</span>
              <span className="text-end">Assigned</span>
              <span className="text-end max-lg:hidden">Activity</span>
              <span className="pe-2.5 text-end">Available</span>
            </TableHead>
            {HORIZONS.map((horizon) => (
              <CategoryGroup
                key={horizon}
                horizon={horizon}
                rows={rowsIn(budget, horizon)}
                onOpen={setOpenCategoryId}
                onAdd={() => setNewCategoryIn(horizon)}
              />
            ))}
          </div>
        </div>
      )}

      {openRow && budget && (
        <CategorySheet
          month={month}
          row={openRow}
          budget={budget}
          open={openCategoryId !== null}
          onOpenChange={(open) => {
            if (!open) setOpenCategoryId(null);
          }}
        />
      )}
      <InputDialog
        open={newCategoryIn !== null}
        onOpenChange={(open) => {
          if (!open) setNewCategoryIn(null);
        }}
        title={newCategoryIn === "later" ? "New category for later" : "New category for now"}
        submitText="Add"
        placeholder={newCategoryIn === "later" ? "e.g. Vacation" : "e.g. Groceries"}
        onSubmit={(name) => {
          if (newCategoryIn) save(space.insert("categories", { name, horizon: newCategoryIn }));
        }}
      />
    </Page>
  );
}

/** The visible categories in a section. A hidden one still holds its money; it just isn't listed. */
function rowsIn(budget: MonthBudget, horizon: Horizon): CategoryMonth[] {
  return budget.categories.filter(
    (row) => !row.category.hidden && horizonOf(row.category) === horizon,
  );
}

/** Shows another month, replacing rather than pushing, so back leaves the budget rather than stepping through months. */
function useShowMonth(): (month: MonthKey) => void {
  const navigate = useNavigate();
  return (month) => void navigate({ to: "/", search: { month }, replace: true });
}

function MonthSwitcher({ month, className }: { month: MonthKey; className: string }) {
  const show = useShowMonth();
  return (
    <div className={className}>
      <Button
        intent="secondary"
        size="icon"
        aria-label="Previous month"
        onClick={() => show(addMonth(month, -1))}
      >
        <CaretLeftIcon />
      </Button>
      {/* A fixed width on desktop, so the arrows stay put from month to month */}
      <h2 className="font-display text-heading lg:w-48 lg:text-center">{formatMonth(month)}</h2>
      <Button
        intent="secondary"
        size="icon"
        aria-label="Next month"
        onClick={() => show(addMonth(month, 1))}
      >
        <CaretRightIcon />
      </Button>
    </div>
  );
}

/** Desktop's header in place of the large title: which month is showing, and the way to others. */
function MonthBar({ month }: { month: MonthKey }) {
  const show = useShowMonth();
  const today = currentMonth();
  return (
    <div className="sticky top-0 z-20 flex items-center gap-4 border-b border-border vellum-flush px-6 py-3 max-lg:hidden">
      <h1 className="sr-only">Budget</h1>
      <MonthSwitcher month={month} className="flex items-center gap-1" />
      {month !== today && (
        <Button intent="secondary" onClick={() => show(today)}>
          Today
        </Button>
      )}
    </div>
  );
}

/**
 * The month as a whole: what's ready to assign, and on desktop its totals
 * across every category, hidden ones too, since they still hold money.
 */
function MonthCard({ budget }: { budget: MonthBudget }) {
  let assignedMilli = 0;
  let activityMilli = 0;
  let availableMilli = 0;
  for (const row of budget.categories) {
    assignedMilli += row.assignedMilli;
    activityMilli += row.activityMilli;
    availableMilli += row.availableMilli;
  }
  const totals = [
    { label: `Assigned in ${formatMonthName(budget.month)}`, amountMilli: assignedMilli },
    { label: "Activity", amountMilli: activityMilli },
    { label: "Available", amountMilli: availableMilli },
  ];
  return (
    <Card className="gap-1 p-5">
      <span className="font-display text-label font-medium text-text-muted">Ready to assign</span>
      <span className="font-display text-title text-accent tabular-nums">
        {formatMoney(budget.readyToAssignMilli)}
      </span>
      {budget.readyToAssignMilli < 0 && (
        <span className="text-caption text-danger">
          More is assigned than you have. Take some back from a category.
        </span>
      )}
      <dl className="mt-3 flex flex-col border-t border-border max-lg:hidden">
        {totals.map(({ label, amountMilli }) => (
          <div
            key={label}
            className="flex justify-between gap-3 border-b border-border py-2.5 last:border-b-0 last:pb-0"
          >
            <dt className="text-text-muted">{label}</dt>
            <dd className="tabular-nums">{formatMoney(amountMilli)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Activity shows only on desktop, where there is room for a fourth column. */
const ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_6rem_7rem] gap-2 lg:grid-cols-[minmax(0,1fr)_6rem_6rem_7rem] xl:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] xl:gap-4";

/** A section's heading row, carrying its totals in the table's columns, then its categories. */
function CategoryGroup({
  horizon,
  rows,
  onOpen,
  onAdd,
}: {
  horizon: Horizon;
  rows: CategoryMonth[];
  onOpen: (categoryId: CategoryID) => void;
  onAdd: () => void;
}) {
  let assignedMilli = 0;
  let activityMilli = 0;
  let availableMilli = 0;
  for (const row of rows) {
    assignedMilli += row.assignedMilli;
    activityMilli += row.activityMilli;
    availableMilli += row.availableMilli;
  }

  return (
    <section className="flex flex-col">
      <div
        className={cx(
          ROW_COLUMNS,
          "-mx-2 items-center border-b border-border px-2 pt-5 pb-1 font-medium tabular-nums",
        )}
      >
        <span className="flex min-w-0 items-center gap-1">
          <h2 className="truncate font-display text-subhead">{horizonLabel(horizon)}</h2>
          <Button
            intent="ghost"
            size="icon-sm"
            aria-label={`New category ${horizonLabel(horizon).toLowerCase()}`}
            aria-haspopup="dialog"
            onClick={onAdd}
          >
            <PlusIcon />
          </Button>
        </span>
        <span className="text-end">{formatMoney(assignedMilli)}</span>
        <span className="text-end max-lg:hidden">{formatMoney(activityMilli)}</span>
        <span className="pe-2.5 text-end">{formatMoney(availableMilli)}</span>
      </div>
      {rows.length === 0 && (
        <p className="py-3 text-text-muted">
          {horizon === "now"
            ? "Nothing yet. Add what you spend on each month, like rent and groceries."
            : "Nothing yet. Add what you're saving toward, like a trip or car repairs."}
        </p>
      )}
      {rows.map((row) => (
        <CategoryRow key={row.category.id} row={row} onOpen={() => onOpen(row.category.id)} />
      ))}
    </section>
  );
}

function CategoryRow({ row, onOpen }: { row: CategoryMonth; onOpen: () => void }) {
  const spending = spendingOf(row);
  const label = spendingLabel(spending);
  return (
    <TableRow
      aria-haspopup="dialog"
      className={cx(ROW_COLUMNS, "min-h-14 items-center")}
      onClick={onOpen}
    >
      <span className="flex min-w-0 flex-col gap-1.5 py-2">
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="truncate">{row.category.name}</span>
          {label !== null && (
            <span className={spendingLabelVariants({ overspent: spending.kind === "overspent" })}>
              {label}
            </span>
          )}
        </span>
        <SpendingBar spending={spending} />
      </span>
      <span className="text-end text-control text-text-muted tabular-nums">
        {formatMoney(row.assignedMilli)}
      </span>
      <span className="text-end text-control text-text-muted tabular-nums max-lg:hidden">
        {formatMoney(row.activityMilli)}
      </span>
      <span className="text-end">
        <AvailableAmount amountMilli={row.availableMilli} />
      </span>
    </TableRow>
  );
}

// Desktop only: on phones the name needs all of its column
const spendingLabelVariants = cva("ms-auto shrink-0 text-caption max-lg:hidden", {
  variants: { overspent: { true: "text-danger", false: "text-text-muted" } },
});

const spendingTrackVariants = cva("block h-1 overflow-hidden rounded-full", {
  variants: { overspent: { true: "bg-danger", false: "bg-border" } },
});

/** What's left of what the category had, in green, the way its available pill colors it; red when overspent. */
function SpendingBar({ spending }: { spending: Spending }) {
  return (
    <span
      aria-hidden
      className={spendingTrackVariants({ overspent: spending.kind === "overspent" })}
    >
      <span
        className="block h-full rounded-full bg-success"
        style={{ width: `${shareLeft(spending) * 100}%` }}
      />
    </span>
  );
}
