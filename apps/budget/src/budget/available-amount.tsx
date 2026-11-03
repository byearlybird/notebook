import { cva } from "class-variance-authority";
import { formatMoney } from "../money";

const availableVariants = cva(
  "inline-block rounded-control px-2.5 py-0.5 text-control tabular-nums",
  {
    variants: {
      standing: {
        overspent: "bg-danger font-medium text-on-fill",
        empty: "bg-surface text-text-muted",
        funded: "border border-success-border text-success",
      },
    },
  },
);

/** A category's available money as a pill: red when overspent, quiet at zero, green when there's money to spend. */
export function AvailableAmount({ amountMilli }: { amountMilli: number }) {
  const standing = amountMilli < 0 ? "overspent" : amountMilli === 0 ? "empty" : "funded";
  return <span className={availableVariants({ standing })}>{formatMoney(amountMilli)}</span>;
}
