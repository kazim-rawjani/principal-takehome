# Assumptions

Two groups. The first were accepted when the clarify answers were given, including the instruction to record `PROMPTS.md` as assumptions. The second were required to produce numbers, journals, and dates. M-1 through M-18 are confirmed.

## Accepted from clarify — 2026-12-15

| Id | Decision |
| --- | --- |
| ACC-1 | Currency is configurable. No conversion is supported. |
| ACC-2 | An accounting period closes on the 1st of the next month by default. That day is configurable. |
| ACC-3 | The engine accepts a project to initialize a contract, then accepts usage as it arrives. |
| ACC-4 | Functional behavior does not break the three rules in `fixture.json`. |
| ACC-5 | This is a core engine. A platform is out of scope. |
| ACC-6 | Entered data is not corrected in place. Void is the correction. |
| ACC-7 | TypeScript unit tests only. No UI. |
| ACC-8 | A scenario pool, in addition to unit tests, covers the billing cases. |
| ACC-9 | Client-data input completes in under 200 ms at p99. |
| ACC-10 | Storage is in memory only. |
| ACC-11 | Restart clears all state. |
| ACC-12 | Output is invoices and journals from the fixture's projects, labor, expenses, and chart. |
| ACC-13 | Input includes a run-up-to date, and a separate option to close the month once the close day is reached. |
| DEC-1 | Both lifecycles are in force: a project draft for a date range, and run-up-to-date plus month close. |
| DEC-2 | Posting an invoice creates journals, and a payment creates journals. |
| DEC-3 | Void leaves the March journals in place and posts reversing entries in the open period. |
| DEC-4 | The PRJ-B decrease is a separate credit document, not an invoice line. |
| DEC-5 | The client sees the full usage line plus a separate adjustment line. |
| DEC-6 | Labor above the bill max is an overage adjustment. Percent complete already billed above the current percent is the credit. |

## Adopted to produce the money

These are not in the three source documents. They are labeled so they can be changed without hunting through the code.

| Id | Choice used in the code |
| --- | --- |
| M-1 | **Confirmed.** Round half-up to the cent on each line, each write-down, each markup, and on tax. `55.00 * 8.25%` becomes `4.54`, matching `INV-1041`. |
| M-2 | **Confirmed.** Write-down is applied to the gross line before the labor cap. Expenses never consume the cap. One invoice-level overage line carries the labor above the cap. Write-downs and that overage post to account `4900`. |
| M-3 | **Confirmed.** The credit amount is `fee * (billed percent - current percent) / 100` = `2500.00`. It is included only when the draft range contains the date in `percent_complete_set_by`. Journal: debit `4000`, credit `2300`. No tax. No retainer. |
| M-4 | **Confirmed.** Void of an open-period invoice updates `retainer_balance` in that period. Void of a closed-period invoice posts an adjusting entry in the open period and does not rewrite the closed journals. `retainer_balance` follows the ledger: after voiding `INV-1041`, `500.00` becomes `700.00`. |
| M-5 | **Confirmed.** April drafts use the fixture as it stands, without voiding first. On a multi-project preview or `runUpTo`, retainer is applied in project-id order and is not applied to a credit. |
| M-6 | **Confirmed.** The void date is an argument. The required void uses `2026-04-14`, which is inside open April. |
| M-7 | **Confirmed.** "API" means the in-process TypeScript methods. The p99 budget is on `acceptClientData`. There is no HTTP server. |
| M-8 | **Confirmed.** `runUpTo` posts one document per project for unbilled activity from the open period's start through that date. A later run bills only what is still unbilled, so a run each day creates a new invoice for that day. |
| M-9 | **Confirmed.** Each client has its own currency. Nothing is converted. Usage and other client data must use that client's currency. A new client with no currency uses the engine default, which is USD. The fixture client is USD from `meta.currency`. |
| M-10 | **Confirmed.** `closePeriod` still closes a period on or after its close day. `runUpTo` also closes every open period whose close day is on or before the run date, after billing that period through its end. A run dated 2026-04-14 does not close April. A run dated 2026-05-01 does. |
| M-11 | **Confirmed.** A payment debits `1100` and credits `1200` for the cash applied. An optional merchant fee debits `6100` and credits `1100`. An invoice with payments cannot be voided. |
| M-12 | **Confirmed.** Posting marks every usage row in the range billed, including hours that sit in the overage, so they are not billed again. |
| M-13 | **Confirmed.** `labor_billed_to_date` increases by the billable labor only (gross, minus write-down, minus overage). |
| M-14 | **Confirmed.** The document date is the end of the requested range. Posting recalculates from current unbilled usage rather than trusting a stale draft object. |
| M-15 | **Confirmed.** Duplicate ids are rejected. Unbilled rows are not edited. |
| M-16 | **Confirmed.** Unbilled labor uses the employee `bill_rate`. |
| M-17 | **Confirmed.** Time or expenses on a fixed-fee project in the draft range are rejected. The fixture has none. |
| M-18 | **Confirmed.** Closing a period opens the next calendar month, from the 1st through the last day, if that period is not already loaded. Loading the fixture does not invent periods for months that were already closed. |
