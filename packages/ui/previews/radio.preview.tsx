import { Radio, RadioGroup } from "@studio/ui";

export function Default() {
  return (
    <RadioGroup aria-label="Billing" defaultValue="monthly">
      <label className="flex items-center gap-2">
        <Radio value="monthly" />
        Monthly
      </label>
      <label className="flex items-center gap-2">
        <Radio value="yearly" />
        Yearly
      </label>
      <label className="flex items-center gap-2 text-text-disabled">
        <Radio disabled value="lifetime" />
        Lifetime
      </label>
    </RadioGroup>
  );
}
