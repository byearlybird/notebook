# budget

An envelope budget in the spirit of YNAB, synced end-to-end encrypted through
Starling: money that arrives is ready to assign until it's given a job in a
category, and spending comes out of the category it was for. A proof of
concept: checking, savings and cash accounts, entered by hand or imported
through SimpleFIN Bridge. The model and the rules are in
[budget-model](../../docs/decisions/budget-model.md).

## Budget

- **Categories** sit in two fixed sections, For now (what's spent this month)
  and For later (what's saved toward), in place of groups to manage. Both
  follow the same rules; the section is only how they're shown. Categories are
  hidden, never deleted, and only once they hold no money.
- **A month** shows Ready to assign, then each visible category's assigned
  amount and what's available, with a bar for how much of its money is left;
  desktop adds its activity, how much it has spent, and the month's totals.
  Tapping a category opens it to change what it's given, fill in last month's
  amount, move it between sections or rename it.
- **Overspending** shows red. The category's sheet offers to cover it from a
  category with money left this month; left uncovered, it comes out of next
  month's Ready to assign.
- The math is one pure function, `budgetMonth` (`src/budget/budget.ts`), over
  every record: nothing derived is stored.

## Accounts

- An account opens with what it holds today, recorded as a transaction into
  Ready to assign, so a balance is always the sum of its transactions.
- On desktop the sidebar lists every account by kind with its balance, and
  the accounts page is a table with each one's cleared balance too.
- **Transactions** are added, changed and deleted from an account's register,
  newest first, under their days on phones and in a table on desktop, with
  the balance and the cleared balance at the top. Each has one category, or
  Ready to assign for income, and a payee picked as you type, or created from
  what you typed. Splits are in the data model (`lines`) and show, but can't
  be made or changed yet.

## Bank sync

The accounts page's sync button connects SimpleFIN Bridge with a setup token,
then links each bank account to a budget account, or opens a new one at the
bank's balance. Sync now imports what each linked account posted since it was
linked, cleared and without a category, with the bank's name for its payee,
created as a payee if there's none yet. An import for the same amount as a
transaction typed within 10 days replaces it and keeps its category; the
transaction's sheet can undo that. Bridge is reached through the ai
Worker (`pnpm dev:ai`). The rules are in
[budget-bank-sync](../../docs/decisions/budget-bank-sync.md); the code is in
`src/bank/`.

## Not yet

Filtering by payee, merging payees, rules for renaming the bank's payees,
transfers between accounts, making splits, CSV import, credit cards,
targets, reports and sharing a budget between two people. The icons in
`public/` are Tasks' until Budget has its own.

## Data

`src/db.ts` declares the collections: `accounts`, `categories`,
`transactions` and `assignments`, read whole and summed in memory. Amounts are
integer milliunits (`src/money.ts`). Set up as Tasks is: the same Worker,
sign-in with an emailed code, and a passphrase.

## Running

From the repo root:

```sh
pnpm dev:budget                         # browser at http://localhost:1425
pnpm exec vp run --filter budget test   # unit tests (Vitest)
pnpm exec vp run --filter budget build  # production bundle: client and Worker
```

Sign-in codes print in the dev server's output. Routes are files in
`src/routes/`, from which the router's Vite plugin generates the committed
`src/routeTree.gen.ts`.

## Deploying

Budget deploys to `budget.byearlybird.com` on every merge to `main`, and pull
requests get Previews backed by `budget-accounts-preview`. To release by hand,
which also applies the database's migrations:

```sh
pnpm exec vp run --filter budget release
```

Sign-in codes come from `budget@byearlybird.com`, on the domain Notebook already
onboarded for email.
