import { save } from "@studio/app";
import {
  Button,
  Field,
  FieldError,
  FieldLabel,
  Input,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
  Sheet,
} from "@studio/ui";
import { useState } from "react";
import { moveAssigned, setAssigned } from "../actions";
import { horizonLabel, horizonOf, HORIZONS } from "../categories/category";
import type { Category, CategoryID, Horizon } from "../categories/category";
import { formatMoney, formatMoneyInput, parseMoney } from "../money";
import { addMonth, formatMonthName } from "../month";
import type { MonthKey } from "../month";
import { useBudgetSpace } from "../queries";
import { assignedAmount, assignmentID } from "./assignment";
import type { CategoryMonth, MonthBudget } from "./budget";

type Draft = { name: string; assigned: string; horizon: Horizon };

/**
 * One category's month: what it was given, spent and has left; covering it
 * when overspent; and its name and section. Save writes only what changed, so
 * it never overwrites another device's edit to something left alone here.
 */
export function CategorySheet({
  month,
  row,
  budget,
  open,
  onOpenChange,
}: {
  month: MonthKey;
  row: CategoryMonth;
  budget: MonthBudget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const space = useBudgetSpace();
  const { category } = row;
  const [draft, setDraft] = useState<Draft>(() => draftOf(row));
  const assigned = parseMoney(draft.assigned, "amount");

  function submit() {
    if (!assigned.ok) return;
    const name = draft.name.trim();
    const changes: Partial<Pick<Category, "name" | "horizon">> = {
      ...(name !== "" && name !== category.name && { name }),
      ...(draft.horizon !== horizonOf(category) && { horizon: draft.horizon }),
    };
    if (Object.keys(changes).length > 0) save(space.update("categories", category.id, changes));
    if (assigned.value !== row.assignedMilli) {
      save(setAssigned(space, month, category.id, assigned.value));
    }
    onOpenChange(false);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={category.name}
      description={`${horizonLabel(horizonOf(category))} · ${formatMonthName(month)}`}
      footer={
        <Button className="flex-1" disabled={!assigned.ok} onClick={submit}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-3 gap-2">
          <Figure label="Assigned" amountMilli={row.assignedMilli} />
          <Figure label="Activity" amountMilli={row.activityMilli} />
          <Figure label="Available" amountMilli={row.availableMilli} />
        </dl>

        {row.availableMilli < 0 && (
          <CoverOverspending
            month={month}
            row={row}
            budget={budget}
            onCovered={() => onOpenChange(false)}
          />
        )}

        <Field invalid={!assigned.ok}>
          <FieldLabel>Assigned in {formatMonthName(month)}</FieldLabel>
          <Input
            inputMode="decimal"
            value={draft.assigned}
            onChange={(event) => setDraft({ ...draft, assigned: event.currentTarget.value })}
          />
          {!assigned.ok && <FieldError match>Enter an amount, such as 150 or 42.50.</FieldError>}
        </Field>
        <LastMonthButton
          month={month}
          categoryId={category.id}
          onPick={(amountMilli) => setDraft({ ...draft, assigned: formatMoneyInput(amountMilli) })}
        />

        <Field>
          <FieldLabel>Section</FieldLabel>
          <SegmentedControl
            aria-label="Section"
            value={draft.horizon}
            onValueChange={(value) => {
              const horizon = HORIZONS.find((candidate) => candidate === value);
              if (horizon) setDraft({ ...draft, horizon });
            }}
          >
            {HORIZONS.map((horizon) => (
              <SegmentedControlItem key={horizon} value={horizon}>
                {horizonLabel(horizon)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </Field>

        <Field>
          <FieldLabel>Name</FieldLabel>
          <Input
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
          />
        </Field>

        <HideCategory category={category} budget={budget} onHidden={() => onOpenChange(false)} />
      </div>
    </Sheet>
  );
}

const draftOf = (row: CategoryMonth): Draft => ({
  name: row.category.name,
  assigned: formatMoneyInput(row.assignedMilli),
  horizon: horizonOf(row.category),
});

function Figure({ label, amountMilli }: { label: string; amountMilli: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-content bg-surface-hover p-3">
      <dt className="text-caption text-text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{formatMoney(amountMilli)}</dd>
    </div>
  );
}

/**
 * Overspending covered from a category that has money left this month, as
 * much as it can give. Left uncovered, it comes out of next month's Ready to
 * assign instead.
 */
function CoverOverspending({
  month,
  row,
  budget,
  onCovered,
}: {
  month: MonthKey;
  row: CategoryMonth;
  budget: MonthBudget;
  onCovered: () => void;
}) {
  const space = useBudgetSpace();
  const overspentMilli = -row.availableMilli;
  const sources = budget.categories.filter(
    (candidate) => candidate.category.id !== row.category.id && candidate.availableMilli > 0,
  );
  const [sourceId, setSourceId] = useState<CategoryID | null>(sources[0]?.category.id ?? null);
  const source = sources.find((candidate) => candidate.category.id === sourceId);
  const coverMilli = source ? Math.min(overspentMilli, source.availableMilli) : 0;

  return (
    <div className="flex flex-col gap-3 rounded-content border border-danger-border p-4">
      <p className="text-text-muted">
        You've spent {formatMoney(overspentMilli)} more than you have here. Cover it from another
        category, or it comes out of {formatMonthName(addMonth(month, 1))}'s Ready to assign.
      </p>
      {sources.length === 0 ? (
        <p className="text-caption text-text-muted">No other category has money left this month.</p>
      ) : (
        <>
          <Field>
            <FieldLabel>Cover from</FieldLabel>
            <Select
              items={sources.map((candidate) => ({
                value: candidate.category.id,
                label: candidate.category.name,
              }))}
              value={sourceId}
              onValueChange={(next) => setSourceId(next)}
            >
              <SelectTrigger>
                <SelectValue>
                  {(chosen: CategoryID | null) => {
                    const picked = sources.find((candidate) => candidate.category.id === chosen);
                    return picked
                      ? `${picked.category.name} · ${formatMoney(picked.availableMilli)} available`
                      : "Choose a category";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {sources.map((candidate) => (
                  <SelectItem key={candidate.category.id} value={candidate.category.id}>
                    {candidate.category.name} · {formatMoney(candidate.availableMilli)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>
          <Button
            disabled={!source}
            onClick={() => {
              if (!source) return;
              save(
                moveAssigned(space, month, {
                  fromId: source.category.id,
                  toId: row.category.id,
                  amountMilli: coverMilli,
                }),
              );
              onCovered();
            }}
          >
            Cover {formatMoney(coverMilli)}
          </Button>
        </>
      )}
    </div>
  );
}

/** Fills the amount with what the category was given last month, for a bill that's the same every month. */
function LastMonthButton({
  month,
  categoryId,
  onPick,
}: {
  month: MonthKey;
  categoryId: CategoryID;
  onPick: (amountMilli: number) => void;
}) {
  const space = useBudgetSpace();
  const lastMonth = addMonth(month, -1);
  return (
    <Button
      intent="secondary"
      size="sm"
      className="self-start"
      onClick={() => {
        save(
          space
            .get("assignments", assignmentID(lastMonth, categoryId))
            .then((assignment) => onPick(assignedAmount(assignment))),
        );
      }}
    >
      Same as {formatMonthName(lastMonth)}
    </Button>
  );
}

/**
 * Hides a category from the budget. It must hold no money first, since a
 * hidden category's money would still count but show nowhere. Nothing is
 * deleted: transactions and past months still name it.
 */
function HideCategory({
  category,
  budget,
  onHidden,
}: {
  category: Category;
  budget: MonthBudget;
  onHidden: () => void;
}) {
  const space = useBudgetSpace();
  const availableMilli =
    budget.categories.find((row) => row.category.id === category.id)?.availableMilli ?? 0;

  return (
    <div className="flex flex-col gap-1">
      <Button
        intent="ghost-danger"
        className="self-start"
        disabled={availableMilli !== 0}
        onClick={() => {
          save(space.update("categories", category.id, { hidden: true }));
          onHidden();
        }}
      >
        Hide category
      </Button>
      {availableMilli !== 0 && (
        <p className="text-caption text-text-muted">
          Move its {formatMoney(availableMilli)} to another category before hiding it.
        </p>
      )}
    </div>
  );
}
