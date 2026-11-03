import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";
import { absurd, parseID } from "@studio/utils";
import type { Branded, ParseError, Result } from "@studio/utils";

/** An account's ID, made by the device that opened the account. */
export type AccountID = Branded<string, "AccountID">;

const newAccountID = (): AccountID => crypto.randomUUID() as AccountID;

/** Kinds of account the budget spends from. Credit cards, and accounts tracked outside the budget, come later. */
export const ACCOUNT_KINDS = ["checking", "savings", "cash"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

const bankLinkSchema = s.object({
  /** `BankAccount.key`: its SimpleFIN connection and account ID */
  key: s.string(),
  /**
   * The balance date the bank reported when the account was linked, in Unix
   * seconds. Only transactions posted after it are imported: the account's
   * own transactions already add up to the balance before it.
   */
  importAfterSec: s.number(),
});
export type BankLink = Infer<typeof bankLinkSchema>;

/**
 * Somewhere money is kept. Its balance is never stored: it is the sum of its
 * transactions (`accountBalance`), starting with the one that opened it, so
 * no merge can leave a stored total out of step with them.
 */
export const accountSchema = s.object({
  id: s.default(s.string<AccountID>(), newAccountID),
  createdAt: s.default(s.string(), () => new Date().toISOString()),
  name: s.string(),
  kind: s.enum(ACCOUNT_KINDS),
  /**
   * The bank account it imports from through SimpleFIN (`bank/simplefin.ts`).
   * Absent from accounts never linked, and null once unlinked, since a patch
   * can't clear a field.
   */
  bank: s.optional(s.nullable(bankLinkSchema)),
});
export type Account = Infer<typeof accountSchema>;

export function parseAccountID(value: unknown): Result<AccountID, ParseError> {
  return parseID<AccountID>(value, "account ID");
}

/** Accounts in the order they were opened, so a list never jumps when one is renamed. */
export function sortAccounts(accounts: readonly Account[]): Account[] {
  return accounts.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export function accountKindLabel(kind: AccountKind): string {
  switch (kind) {
    case "checking":
      return "Checking";
    case "savings":
      return "Savings";
    case "cash":
      return "Cash";
    default:
      return absurd(kind);
  }
}
