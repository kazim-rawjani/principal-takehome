# Design

Ledgerline is an in-memory TypeScript engine. `npm test` runs the unit tests and the scenario pool. `npm run demo` prints the April drafts, the posting journals, and the void of `INV-1041`.

## Decisions

Drafts do not change state. `post` and `runUpTo` recalculate from unbilled usage and then write journals. Both entry points exist: a project plus a date range, and a run-up-to date. A period can be closed with `closePeriod` on or after its close day (the 1st of the next month, configurable). `runUpTo` also closes a period once the run date reaches that close day, after billing the period through its end.

The client sees every usage line at gross, then a write-down line when `write_down_pct` is set, then one labor line for the amount above the bill max. Expenses are marked up, written down the same way, taxed at 8.25%, and do not consume the cap. Labor is not taxed. The printed total is the sum of those lines plus tax. Adjustments post to `4900`.

PRJ-B's drop from 60% to 55% is a credit memo for $2,500, not an invoice line. It debits fee revenue `4000` and credits unapplied credits `2300`. A percent increase is a normal fee invoice. Retainer auto-applies to invoices only, in project-id order.

Void keeps the March journals and posts an equal-and-opposite pair dated in an open period. Billed rows return to unbilled, labor billed-to-date drops by the voided labor, and the retainer applied on that invoice is restored. Payments are a second journal (cash `1100` to accounts receivable `1200`, optional merchant fee `6100`). A paid invoice is not voided.

Money is integer cents, half-up. That reproduces the stored tax of $4.54 on the $55 expense line.

## April 1–14, from the fixture as loaded

| Document | Total | Tax | Retainer | Due / credit |
| --- | --- | --- | --- | --- |
| PRJ-A invoice | 876.25 | 21.05 | 500.00 | 376.25 due |
| PRJ-B credit | 2500.00 | 0.00 | 0.00 | 2500.00 credit |

PRJ-A billable labor is $600.00, the room left under the $10,000 cap. Gross labor is $1,287.50, write-down is $75.00, and the overage line is $612.50.

## Confirmed choices

M-1 through M-18 in `ASSUMPTIONS.md` are confirmed. The ones that differ from the first build are: currency is per client, `runUpTo` closes a period once its close day is reached, and closing a period opens the next month.

## Cut

No HTTP service, database, UI, or currency conversion. Credit memos cannot be voided yet. Closing a period opens the next month when that month is not already loaded.
