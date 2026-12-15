# Ledgerline user guide

Ledgerline is an in-memory invoicing engine for one professional-services client. It drafts invoices, posts balanced journals, applies a retainer, records payments, voids a posted invoice, and closes an accounting period. There is no database, no web server, and no user interface. Each console command loads `fixture.json`, does one job, prints the result, and exits. Nothing is saved.

Today in the fixture is **2026-04-14**. The currency of Harbor & Pine Architects (`CL-100`) is **USD**.

## Run it from the shell

From the project directory:

```bash
npm test
npm run typecheck
npm run demo
```

`npm test` runs the unit tests and the scenario file. `npm run typecheck` checks TypeScript. `npm run demo` prints the April drafts, the journals from a run through 2026-04-14, and the void of `INV-1041`. Those three steps use three separate engines. The void does not undo the run you just saw.

Single commands:

```bash
npm run ledgerline -- draft --from 2026-04-01 --to 2026-04-14
npm run ledgerline -- run --date 2026-04-14
npm run ledgerline -- void --invoice INV-1041 --date 2026-04-14
npm run ledgerline -- close --period 2026-04 --as-of 2026-05-01
npm run ledgerline -- help
```

`draft` only previews. It does not mark time or expenses billed and it does not write journals. `run` posts one document per project for unbilled work from the start of the open period through that date. `void` posts an adjusting entry when the original invoice is in a closed period. `close` closes the named period when the as-of date is on or after the close day, and opens the next month if it is not already loaded.

Omit the flags to use the defaults: draft from 2026-04-01 through 2026-04-14, run and void on 2026-04-14, close April as of 2026-05-01, void invoice `INV-1041`.

## What the April commands produce

Draft or run for April 1–14, with `INV-1041` still posted:

| Document | Total | Tax | Retainer | Result |
| --- | --- | --- | --- | --- |
| PRJ-A invoice | 876.25 | 21.05 | 500.00 | 376.25 due |
| PRJ-B credit | 2500.00 | 0.00 | none | 2500.00 credit |

PRJ-A labor charged to the client is 600.00, which is the room left under the 10,000.00 cap. Gross labor is 1,287.50, the write-down is 75.00, and the overage line is 612.50.

Voiding `INV-1041` on 2026-04-14 leaves the March journals in place, posts two adjusting entries dated 2026-04-14, restores the retainer from 500.00 to 700.00, and sets PRJ-A labor billed to date back to 8,400.00.

## How a draft is built

**Hourly project (PRJ-A).** Each unbilled time entry in the date range is priced at the employee's bill rate. Each expense is cost plus its markup. A write-down percentage becomes its own negative line. The labor cap applies to labor only, after write-downs. Everything above the remaining cap is one line, "Labor over bill max". Expenses are outside the cap. Labor is not taxed. Expenses, including expense write-downs, are taxed at 8.25%. Amounts round half-up to the cent on each step. The printed total is the sum of every visible line plus tax.

**Fixed fee (PRJ-B).** The fee is 50,000.00, billed by percent complete. When the current percent is below the percent already billed, and the draft range includes the date the PM set the new percent (2026-04-13), the engine issues a credit memo for the difference. 60% billed and 55% current is a 2,500.00 credit. That credit has no tax and no retainer. Its journal debits fee revenue `4000` and credits unapplied client credits `2300`. A percent increase is a normal fee invoice. Time or expenses on a fixed-fee project in the range are rejected.

**Retainer.** When `retainer_auto_apply` is true, the retainer is applied to invoices in project-id order, up to the amount due. It is not applied to a credit. A draft uses the fixture as loaded. It does not void `INV-1041` first.

**Posting journals for an invoice.** Debit accounts receivable `1200` for the total. Debit billing adjustments `4900` for write-downs and the labor overage. Credit fee revenue `4000` for gross labor or the fee. Credit reimbursable expense revenue `4100` for gross expenses. Credit sales tax payable `2100` for tax. If a retainer applies, a second journal debits client retainers `2200` and credits accounts receivable `1200`.

**Payment.** Cash `1100` is debited and accounts receivable `1200` is credited for the amount applied. An optional merchant fee debits `6100` and credits cash. There is no payment command in the console. Payments are available on the engine object. An invoice that has a payment cannot be voided.

## Constraints

- The invoice total equals the lines the client sees, plus tax.
- A retainer applies automatically only when the client's flag is true.
- Nothing is posted into a closed period. March is closed. April is open. A void date must fall in an open period.
- Currency is per client. The engine does not convert. Client data in another currency is rejected.
- Entered ids cannot be reused or edited. Void is the only correction for a posted invoice.
- Storage is the process memory. Restart, or the end of a console command, drops every invoice, journal, and usage row that was not in `fixture.json`.
- Client-data input is required to finish in under 200 ms at p99. That budget is on `acceptClientData`, not on an HTTP server.
- The labor rate for unbilled time is the employee `bill_rate`.
- The document date is the last day of the requested range. `post` recalculates from whatever is still unbilled. It does not freeze an earlier draft.
- `labor_billed_to_date` increases only by the labor the client is charged, after write-down and overage.
- Hours above the cap are still marked billed, so they are not invoiced again.
- A period closes on the 1st of the next month unless `periodCloseDay` is set to another day from 1 through 28. `runUpTo` closes an open period after billing it when the run date is on or after that close day. `close` does the same when called directly. Closing a period opens the next calendar month if that month is not already loaded.

## Limitations

- One process, one fixture. Commands do not share state with each other.
- No HTTP API, database, UI, or currency conversion.
- A credit memo cannot be voided.
- Fixed-fee projects cannot carry time or expenses in a billing range.
- A paid invoice cannot be voided. Reverse the payment first; the console does not do that for you.
- The engine will not invent a period for a date that is not covered, except the next month created when a period closes.
- Merchant fees and payments are engine methods, not console commands.
- The chart accounts, tax rate, and the two projects come from the fixture. The console does not edit them.

## Where the decisions are written

`ASSUMPTIONS.md` lists every confirmed choice. `DESIGN.md` is the one-page design. `docs/TEST_REPORT.md` is the latest test run.
