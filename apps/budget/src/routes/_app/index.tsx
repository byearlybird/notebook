import { createFileRoute } from "@tanstack/react-router";
import { BudgetPage } from "../../budget/budget-page";
import { currentMonth, parseMonthKey } from "../../month";
import type { MonthKey } from "../../month";

export const Route = createFileRoute("/_app/")({
  // A month that doesn't parse shows this month rather than an error
  validateSearch: (search: Record<string, unknown>): { month?: MonthKey } => {
    const month = parseMonthKey(search.month);
    return month.ok ? { month: month.value } : {};
  },
  component: BudgetRoute,
});

function BudgetRoute() {
  const { month } = Route.useSearch();
  return <BudgetPage month={month ?? currentMonth()} />;
}
