# Budget: stored facts, derived totals

2026-11-03

Budget is an envelope budget on Starling, whose sync merges records field by field, lets the later write in server order win, and drops a create whose ID already exists. A budget's totals (balances, what a category has left, Ready to assign) depend on every transaction and assignment before them, so a stored total would go stale the moment two devices edited at once.

## Decision

- **Only facts are stored:** accounts, categories, payees, transactions and assignments. Balances, each category's available money and Ready to assign are computed on read by one pure function, `budgetMonth` (`apps/budget/src/budget/budget.ts`), over every record. A household's few thousand transactions a year sum in milliseconds.
- **Amounts are integer milliunits** (1000 = $1.00), as YNAB's API counts them: exact sums, still plain JSON numbers.
- **A transaction's lines are one field,** and its amount is their sum, so a split's parts can never disagree with its whole after a merge. A line with no category is money in or out of Ready to assign.
- **One assignment per category per month,** under the ID `<month>:<category>`, so every device finds the same record. Its create carries no amount, and an update always sets it: when two devices each create the assignment, the second create is dropped, and an amount it carried would be lost. Assignments are set to 0, never deleted, since a deleted ID can't be reused.
- **Payees are records,** and a transaction points to one by ID, so renaming a payee renames it everywhere and transactions can be found by payee. A new payee's ID comes from its name, lowercased with spacing collapsed, so two devices that create "Corner Market" offline, by hand or by importing it from the bank, make one payee: the second create is dropped. Typing a name finds the payee with that name first; a payee renamed since keeps the ID of its old name, so typing the old name finds it too. A deleted payee's ID can't be reused, so its name, typed again, makes a payee with a random ID. Transactions from before payees keep their text in `payee`, read when they have no `payeeId`, and saving one gives it a payee.
- **Categories sit in two fixed sections,** For now and For later, rather than groups a person manages. Both follow the same rules. Categories are hidden, never deleted, and only when they hold no money.
- **Envelope rules:** available money carries into the next month; overspending resets to zero next month and comes out of that month's Ready to assign; money assigned to a later month isn't ready to assign now. So, for the latest month with data, available money plus Ready to assign equals every account's balance, which a property test checks.

## Consequences

- Typing an amount sets it; moving money between categories, such as to cover overspending, adds to one and subtracts from the other with Starling's increments, in one transaction. Moves made on two devices at once all count. A typed amount replaces moves before it in the server's order, and moves after it add to it.
- Every screen of the budget reads all records. If that grows slow, a `sumBy` read beside Starling's `countBy` would sum in SQL.
- Starling has no sharing between accounts yet, so two people budgeting together would share one sign-in.

## Not adopted

| Alternative                                                                           | Why not                                                                                               |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Only increments, an append-only log of moves summed on read                           | Typed amounts would add up too: two devices each setting Groceries from $400 to $500 would leave $600 |
| Payee as text on each transaction                                                     | Renaming means editing every transaction, and spelling variants split what should be one payee        |
| Category groups                                                                       | Screens to add, rename, order and delete groups, for a split two sections cover                       |
| Overspending in For now returning to Ready to assign at month end, For later carrying | A second rule, and awkward when a category moves section mid-month; revisit after use                 |
