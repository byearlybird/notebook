import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import type { Branded } from "@studio/utils";

/** A payee's ID: derived from its name when it can be (`derivedPayeeID`), otherwise random. */
export type PayeeID = Branded<string, "PayeeID">;

const newPayeeID = (): PayeeID => crypto.randomUUID() as PayeeID;

/**
 * Who a transaction's money went to or came from. A transaction points to one
 * by ID, so renaming a payee renames it everywhere, and transactions can be
 * found by payee.
 */
export const payeeSchema = s.object({
  id: s.default(s.string<PayeeID>(), newPayeeID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  name: s.string(),
});
export type Payee = Infer<typeof payeeSchema>;

/** A name as payees are compared: case and spacing don't make a different payee. */
export function payeeNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/**
 * The ID a payee created for this name takes, so that two devices creating
 * "Corner Market" and "corner market" offline create the same payee: the
 * second create is dropped (see `ensurePayee`). A renamed payee keeps the ID
 * of the name it was created with.
 */
export function derivedPayeeID(name: string): PayeeID {
  return `name/${encodeURIComponent(payeeNameKey(name))}` as PayeeID;
}

/** The payee going by this name, if one does. */
export function payeeNamed(payees: readonly Payee[], name: string): Payee | undefined {
  const key = payeeNameKey(name);
  return payees.find((payee) => payeeNameKey(payee.name) === key);
}

/** Payees A to Z, as a picker lists them. */
export function sortPayees(payees: readonly Payee[]): Payee[] {
  return payees.toSorted((left, right) => left.name.localeCompare(right.name));
}

/**
 * What a transaction's payee is called: its payee's name, or for one recorded
 * before payees existed, the text it was given then; "No payee" when neither.
 */
export function payeeLabel(
  transaction: { readonly payeeId?: PayeeID | null; readonly payee: string },
  payees: ReadonlyMap<PayeeID, Payee>,
): string {
  const payee = transaction.payeeId ? payees.get(transaction.payeeId) : undefined;
  return payee?.name ?? (transaction.payee || "No payee");
}
