import { s } from "@byearlybird/starling-client";
import type { Infer } from "@byearlybird/starling-client";

/** The budget has one SimpleFIN connection at most, under this ID on every device. */
export const SIMPLEFIN_CONNECTION = "simplefin";

/**
 * The SimpleFIN access URL, a secret that reads every account the person
 * connected at SimpleFIN Bridge. It syncs encrypted end to end like any
 * record, so each device can import (docs/decisions/budget-bank-sync.md).
 *
 * The create carries no URL, and an update sets it, as the starling-client
 * README advises for an ID every device makes: two devices that connect at
 * once each create the record, and the create that comes second is dropped.
 * Disconnecting sets the URL to null, since a deleted ID can't be used again.
 */
export const bankConnectionSchema = s.object({
  id: s.string<typeof SIMPLEFIN_CONNECTION>(),
  accessUrl: s.nullable(s.string()),
});
export type BankConnection = Infer<typeof bankConnectionSchema>;
