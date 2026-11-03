# Budget: bank sync through SimpleFIN Bridge

2026-11-03

Typing every purchase is the chore that makes people quit a budget. [SimpleFIN Bridge](https://beta-bridge.simplefin.org) connects a person's banks and serves their accounts and transactions to any app they hand a setup token, over a small open protocol ([protocol](https://www.simplefin.org/protocol.html)). The person pays Bridge, and the budget holds no bank credentials and needs no contract with an aggregator.

## Decision

- **Bridge is reached through the ai Worker** ([ai-worker](ai-worker.md)), at `/simplefin/claim` and `/simplefin/accounts`, rather than from the browser or the budget's own Worker. Bridge's documentation shows only server-side clients and says nothing of CORS, and the ai Worker already fetches secrets (calendar links) anonymously, keeping nothing. Both routes fetch only Bridge's hosts, so neither is a proxy.
- **The access URL syncs, encrypted end to end,** in a `bankConnections` record under a fixed ID, so every device can sync. It reads every connected account, so it is as secret as the budget itself, which is what the encryption already protects.
- **A budget account links to a bank account** (`account.bank`), and imports only what the bank posted after the balance it reported on linking: the account's own transactions make up the balance before that. Opening a new account from a bank account starts it at that balance, so the two agree.
- **An imported transaction's ID is made from the bank's** (`simplefin/<connection>/<account>/<transaction>`), since Bridge's IDs are unique only within an account. Fetching again, or on two devices at once, makes the same record, and the second create is dropped once they sync. That loses nothing, since both carry what the bank sent, and a person's edits are updates. An import someone deleted stays deleted, since a deleted ID can't be inserted again.
- **Imports arrive cleared and without a category,** counting toward Ready to assign until one is chosen. Pending transactions aren't fetched: nothing promises one keeps its ID once it posts.
- **An import that matches a transaction typed by hand replaces it, automatically, with an undo.** A match is an uncleared typed transaction in the same account, for exactly the same amount, dated within 10 days, the closest in date, each matched once; ties are broken by ID, so devices with the same records match alike. The import is created as the bank sent it, then given the typed one's lines and memo by an update, and the typed one is deleted, in one transaction. Written that way, the match survives the import's create being dropped because another device imported it too, and two devices that make the same match write the same thing. The import keeps the typed transaction (`imported.typed`), and undoing brings it back under a new ID and clears the import's category.
- **Sync runs when someone taps Sync now.** Bridge expects 24 requests a day or fewer, and updates about once a day, so syncing on every open would spend that for nothing. Each fetch goes back to the earliest link, at most 89 days (Bridge serves 90 a request).

## Consequences

- The ai Worker sees the access URL and the bank's reply in passing, as it sees a calendar's link and feed, and keeps neither.
- Two devices that sync at the same moment, each seeing different typed transactions, can match one import with different ones: both are deleted, and one's category is kept. An edit to a typed transaction made while another device matches it is lost with it. Two devices undoing one match at once bring it back twice.
- Only an import looks for a match. A transaction typed after its import arrived shows twice until one is deleted.
- A bank that posts a transaction late, dated before the last fetch's window, is missed. Bridge suggests overlapping fetches by five days; the window here only moves when a link is made, so this needs a link older than 89 days.
- Amounts in other currencies import as dollars. The sheet says so.

## Not adopted

| Alternative                                    | Why not                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A route in the budget's own Worker             | It holds the accounts database and the relay, which the ai Worker's separation exists to keep the data away from        |
| Keeping the access URL on one device           | Every other device would need its own token, and Bridge's tokens work once                                              |
| CSV import first                               | Still worth having for banks Bridge lacks, but it is a chore each time, where Bridge is set up once                     |
| Matching that waits for approval, as YNAB does | A review state on every import and a screen to clear it, for matches that are nearly always right; undo covers the rest |
| Plaid or another aggregator                    | A business contract, keys on a server, and a per-connection fee the app would carry                                     |
