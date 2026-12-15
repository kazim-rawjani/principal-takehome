# Alignment review

**Date**: 2026-12-15

**Sources**: `PROMPTS.md`, `README.md`, `fixture.json`

**Result**: the documents are not aligned. No implementation was started.

There is no application code in the repo. This review compares the three documents only.

## Aligned

| Topic | Where it agrees |
| --- | --- |
| Product | An invoicing engine for the fixture’s professional-services data. |
| Fixture rules | Printed total equals visible lines plus tax. Retainer auto-applies when the flag is true. No posting into a closed period. `PROMPTS.md` item 4 says specs must not deviate from those rules. |
| PRJ-A / PRJ-B facts | Hourly labor cap of 10000.00 on labor only. Fixed fee 50000.00 by percent complete. Expense markup. Expense tax 8.25%. Labor not taxable. Write-downs exist. Retainer exists. March closed, April open. Today 2026-04-14. |
| Posted example | `INV-1041` is posted, payments empty, two balanced journals. |
| Shape of the build | TypeScript tests, no UI, no database, in-memory state that disappears on restart. The README allows any language and names TypeScript as preferred. `PROMPTS.md` item 7 requires TypeScript. |
| Output | Invoices and journals from projects, labor, expenses, and the chart of accounts. |

## Not aligned

### 1. What action creates an invoice

- README: a caller drafts one project for a date range. Required drafts are PRJ-A and PRJ-B for April 1–14.
- `PROMPTS.md` item 3: the engine is given project details to initialize a contract, then usage arrives later, and as the day changes the system creates the invoice.
- `PROMPTS.md` item 13: the input is a date to run the engine up to, plus an option to close the month.

These are different products. A single “draft this range” function does not satisfy item 3. An automatic day-change invoice does not satisfy the README’s project-and-range draft unless that behavior is added on purpose.

### 2. What action creates journals

- README item 2: posting an invoice produces balanced journals.
- Fixture: `INV-1041` is `posted`, `payments` is `[]`, and journals already exist for the invoice total and the retainer application.
- `PROMPTS.md` item 3: a payment creates journal entries, and selecting post also creates journal entries.

Payment journals are not in the README task list. Posting journals are required by the README and demonstrated by the fixture. Item 3 names both.

### 3. Void versus a closed period

- README item 3: void `INV-1041`, posted in March, and undo everything it did.
- Fixture rule: nothing may be posted into a closed period. Period `2026-03` is closed. The invoice date and both journal dates are `2026-03-18`.
- `PROMPTS.md` item 6: void is the allowed correction. It does not say how a void is dated.

The requirement to undo the invoice and the requirement not to post into March are both binding. The mechanism is not specified.

### 4. Percent complete went down

The README says PRJ-B is billed by percent complete and the PM has just updated it. The fixture shows `percent_complete_billed` 60, `billed_to_date` 30000.00, and `percent_complete_current` 55, set by the PM on 2026-04-13. No source says whether the April draft bills a decrease, refuses it, or uses another document. Accounts `4900 Billing Adjustments` and `2300 Unapplied Client Credits` exist and are unused. Using either would be a guess.

### 5. Bill max, write-down, and the printed line

The README says the bill max applies to labor only and that some time and expenses carry a write-down. It also says the total must equal the lines the client sees, plus tax. The fixture does not include an invoice that hits the cap or a write-down, so there is no printed example. `PROMPTS.md` does not add a presentation rule.

### 6. “API” and the 200 ms budget

- `PROMPTS.md` item 9: invoicing-engine API calls that input client data finish in under 200 ms at p99.
- `PROMPTS.md` item 5: the platform is out of scope. Item 7: TypeScript unit tests, no UI. Item 10: memory only.
- README: “No UI, database or API needed.”

Item 9 uses the word API. The README says an API is not needed. The performance number has no defined operation until that word is resolved.

### 7. Scope beyond the three-hour brief

The README time-boxes the take-home at 3 hours and says to cut scope and record why. `PROMPTS.md` adds configurable currency with no conversion, configurable period close, contract initialization, streaming usage, day-change invoicing, payments, a scenario-test pool, and a p99 latency bar. Those can be later scope or current scope. The sources do not say which.

## Fixture facts checked, not turned into rules

- `8400.00 + 1000.00 = 9400.00`, matching `labor_billed_to_date` and `billed_history`.
- `60%` of `50000.00` is `30000.00`, matching `billed_to_date` on PRJ-B.
- `INV-1041` lines are `600.00 + 400.00 + 55.00 = 1055.00`. Tax on the 55.00 expense line at 8.25% is `4.5375`, stored as `4.54`. Total `1059.54`. Amount due `1059.54 - 200.00 = 859.54`.
- Both stored journals balance.
- `retainer_balance` is `500.00`. The fixture does not say whether that figure is before or after the `200.00` application.
- April PRJ-A rows `TE-0401` through `TE-0408` and `EX-0401` through `EX-0403` are unbilled. No PRJ-B time or expense rows exist.
- Chart accounts `2300`, `4900`, and `6100` have no journal lines in the fixture.

## Resolution — 2026-12-15

Clarify round 1 closed the five blockers. The user chose both lifecycles, journals on post and on payment, open-period void reversals, a separate credit for the percent-complete decrease, and full lines plus adjustment lines. `PROMPTS.md` is recorded as accepted assumptions. Remaining mechanics are M-1 through M-18 in `ASSUMPTIONS.md`, not silent guesses. The engine and tests implement that set.

## Spec Kit phase

| Phase | State |
| --- | --- |
| constitution | Written. Conflicts are not principles. |
| specify | Written. Unresolved behavior is `NEEDS CLARIFICATION`. |
| clarify | Round 1 answered. Further mechanics are logged assumptions, not open blockers. |
| plan | `plan.md` |
| tasks | `tasks.md`, completed |
| implement | `src/` and `test/` |
| converge | Tests cover the spec's money outcomes. Credit void and fixed-fee usage remain out of scope, as written in `DESIGN.md`. |
