# Ledgerline test report

**Run:** 2026-12-15, `node --test` spec reporter, Node.js 26.15.0

**Result:** 23 passed, 0 failed, 0 skipped. Wall clock 172 ms.

| Suite | Tests | Passed | Suite time |
| --- | ---: | ---: | ---: |
| Draft and billing rules | 7 | 7 | 7.81 ms |
| Engine boundary | 6 | 6 | 20.59 ms |
| Money rounding | 3 | 3 | 0.90 ms |
| Post, void, and payment | 6 | 6 | 6.42 ms |
| Scenario pool | 1 | 1 | 3.54 ms |

Suite time is the sum of the individual test times, not the wall clock. The slowest single test is the p99 client-data check, at 10.89 ms for 200 loads. The budget is 200 ms.

## Draft and billing rules

| Test | Time | Result |
| --- | ---: | --- |
| PRJ-A April draft shows gross lines, write-downs, and one labor overage | 5.50 ms | pass |
| PRJ-B April draft is a credit memo for the percent-complete decrease | 0.51 ms | pass |
| The percent-complete credit is omitted when the range excludes the PM update | 0.28 ms | pass |
| draftRange applies the retainer to PRJ-A and leaves the credit untouched | 0.43 ms | pass |
| Expenses stay outside the labor cap and labor is not taxed | 0.29 ms | pass |
| A fixed-fee increase is an invoice for the delta, and retainer can be turned off | 0.32 ms | pass |
| Fixed-fee usage in the range is rejected until product decides the overage | 0.49 ms | pass |

## Engine boundary

| Test | Time | Result |
| --- | ---: | --- |
| Currency is per client and is not converted | 4.49 ms | pass |
| Entered rows cannot be corrected, and a restart drops state | 0.46 ms | pass |
| A period closes on the 1st of the next month and not before | 3.10 ms | pass |
| runUpTo closes a period once the run date reaches its close day | 1.46 ms | pass |
| The close day can be configured | 0.21 ms | pass |
| Client-data input stays under 200 ms at p99 | 10.89 ms | pass |

## Money rounding

| Test | Time | Result |
| --- | ---: | --- |
| Rounds the stored INV-1041 expense tax half-up to 4.54 | 0.70 ms | pass |
| Rounds fractional hours to the cent on each line | 0.14 ms | pass |
| Rounds a 20 percent write-down and a 10 percent markup in cents | 0.06 ms | pass |

## Post, void, and payment

| Test | Time | Result |
| --- | ---: | --- |
| Posting PRJ-A writes balanced journals and consumes the retainer and the cap | 3.38 ms | pass |
| runUpTo posts the April invoice and the PRJ-B credit, then does not bill them again | 1.14 ms | pass |
| Running up to an earlier day bills only that day, and the next run bills the rest | 0.66 ms | pass |
| Voiding INV-1041 reverses it in the open period and restores what it changed | 0.46 ms | pass |
| Void and post refuse a closed period, and a second void is refused | 0.49 ms | pass |
| A payment posts cash to accounts receivable, and a paid invoice cannot be voided | 0.30 ms | pass |

## Scenario pool

| Test | Time | Result |
| --- | ---: | --- |
| Scenario pool matches fixture.json billing cases | 3.54 ms | pass |

The scenario file is `scenarios/billing-cases.json`. It checks the April PRJ-A printed invoice, the PRJ-B credit of 2,500.00, and the void of `INV-1041` (retainer 700.00, labor billed to date 8,400.00).

## What this run does not prove

The tests do not cover an HTTP server, a saved database, voiding a credit memo, or billing time on a fixed-fee project. Those are outside the engine on purpose. See `docs/USER_GUIDE.md`.
