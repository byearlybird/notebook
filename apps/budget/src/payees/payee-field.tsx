import { CreatableCombobox, Field, FieldLabel } from "@studio/ui";
import type { CreatableChoice } from "@studio/ui";
import type { Payee } from "./payee";

/** A payee to choose, or a new one typed, which is created when the transaction saves (`ensurePayee`). */
export type PayeeChoice = CreatableChoice<Payee> | null;

export function PayeeField({
  payees,
  value,
  onValueChange,
}: {
  /** In the order to list them, such as `sortPayees` */
  payees: readonly Payee[];
  value: PayeeChoice;
  onValueChange: (value: PayeeChoice) => void;
}) {
  return (
    <Field>
      <FieldLabel>Payee</FieldLabel>
      <CreatableCombobox
        items={payees}
        itemLabel={(payee) => payee.name}
        itemKey={(payee) => payee.id}
        value={value}
        onValueChange={onValueChange}
        placeholder="e.g. Corner Market"
      />
    </Field>
  );
}
