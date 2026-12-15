# Module: Post invoice

**Status**: implemented. Journals on post and on payment. See `plan.md`.

**Sources**: README item 2; `PROMPTS.md` item 3; fixture `invoices` and `journal_entries`.

## Stated

Posting produces balanced journal entries against the chart of accounts.

The stored posting of `INV-1041` is the only complete example:

- `JE-1041-1`, 2026-03-18, memo “Post invoice INV-1041”: debit 1200 1059.54; credit 4000 1000.00; credit 4100 55.00; credit 2100 4.54.
- `JE-1041-2`, 2026-03-18, memo “Apply retainer to INV-1041”: debit 2200 200.00; credit 1200 200.00.
- `payments` is empty.

Accounts present on the chart and unused by that posting: 1100 Cash, 2300 Unapplied Client Credits, 4900 Billing Adjustments, 6100 Merchant Fees.

## NEEDS CLARIFICATION

- Are journals created on post, on payment, or on both?
- If payment creates journals, what is the payment record, which accounts does it hit, and is 6100 in that entry?
- Do 2300 or 4900 ever appear on a posting, or only on some other document that is not specified?

## Constraint

A new posting whose date falls in a closed period is forbidden. `INV-1041` itself is already in a closed period and is historical data, not a new posting.
