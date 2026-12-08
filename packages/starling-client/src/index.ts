// A Starling app's side in its webview: `openSession` runs the account's session on this device, which signs in,
// holds the account's key, and tells the app's data when to sync and when to leave.
// Only names a studio app imports are exported; export another when an app needs it.
export { openSession, SpaceMismatchError } from "./session";
export type { ClientActions, OpenedSession, Session, SessionData } from "./session";
export type { PassphraseActions } from "./passphrase";
export type { User } from "@byearlybird/starling-protocol/account";
export { passphraseProblem } from "./account-key";
