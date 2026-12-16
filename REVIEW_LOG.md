# Review log

Findings from the code review of [PR #1](https://github.com/kazim-rawjani/principal-takehome/pull/1). High and medium items are fixed on this branch. Low items stay open.

| ID | Severity | Location | Issue | Status |
| --- | --- | --- | --- | --- |
| H1 | High | `src/store/in-memory-store.ts` | `invoices` was not validated. `null`, a non-array, or a draft with no lines threw out of `fromJson` / `listDrafts` instead of returning `INVALID_WORKSPACE_DATA`. | Fixed |
| H2 | High | `src/store/in-memory-store.ts`, `src/services/draft-invoice-service.ts` | Expenses loaded without a string `category`. Pricing then threw `TypeError` on `.trim()`, and the CLI did not catch it. | Fixed |
| H3 | High | `src/services/draft-invoice-service.ts` | A seeded `draft` with no `billing_period` was returned as `ok: true` with no lines or totals. `listDrafts` could throw on `lines.length`. | Fixed |
| M1 | Medium | `src/store/in-memory-store.ts` | Validation errors `JSON.stringify`'d the whole employee or project, copying extra fields into the error text. | Fixed |
| M2 | Medium | `src/store/in-memory-store.ts` | Invoice sequence used `Number.parseInt` and `+= 1`. Past `2^53` the counter stuck and two projects could share one `INV-…` id. | Fixed |
| M3 | Medium | `src/store/in-memory-store.ts` | Duplicate client ids kept the first record. Duplicate project and employee ids kept the last. Conflicts were silent. | Fixed |
| M4 | Medium | `src/store/in-memory-store.ts`, `src/services/line-pricing-service.ts` | `billed_to_date` could be negative or out of sync with `percent_complete_billed`, so the line text could say `60% -> 60%` or `60% -> 55%` while charging a positive amount. | Fixed |
| M5 | Medium | `src/store/in-memory-store.ts` | Duplicate time-entry and expense ids were kept. A time entry missing `project_id` was skipped and drafting reported `no_billable_items`. | Fixed |
| M6 | Medium | `package.json` | `vitest` `^3.1.3` is in the range `npm audit` reports for tinypool prototype-pollution (critical), Vitest path traversal / mock injection (critical), and `@vitest/mocker` (moderate). Dev-only; the engine has no runtime dependencies. | Fixed |
| L1 | Low | `src/cli/index.ts` | Batch `run` keeps going after a failed command, so earlier drafts stay saved while the process exits `1`. | Open |
| L2 | Low | `src/lib/money.ts` | Amounts cross back through IEEE-754 `number`. Inputs are not required to be 2 decimal places, and cent values above `Number.MAX_SAFE_INTEGER / 100` do not round-trip. | Open |

## Fixed

- **H1.** Workspace load now requires `invoices`, when present, to be an array of objects with an `INV-<digits>` id, status, client, project, invoice date, lines, money totals, and payments. Drafts also need a valid `billing_period`. Malformed rows return `INVALID_WORKSPACE_DATA`.
- **H2.** Expense `category` must be a non-empty string at load. `DraftInvoiceService` returns `INVALID_INPUT` if a custom store still supplies a bad category, so pricing is not reached.
- **H3.** `getDraft` and `listDrafts` require a valid billing period and return `INVALID_INPUT` when it is missing. They no longer return a partial invoice or read `lines.length` on an undefined array.
- **M1.** Employee and project validation errors name the id and the field. They do not serialize the record.
- **M2.** The next invoice number is a `bigint`, capped at 40 digits, and checked against ids already in use.
- **M3.** Identical client rows are still deduplicated. Conflicting client rows are rejected. Duplicate project and employee ids are rejected.
- **M4.** `billed_to_date` must be non-negative and equal `round2(fee × percent_complete_billed / 100)`, using the same cent rounding as the invoice line. The line label follows the percent direction.
- **M5.** Duplicate time-entry and expense ids are rejected. Time entries require `project_id` and `employee_id`.
- **M6.** `vitest` is upgraded to `^5.1.2` (installed `5.1.2`). `npm audit` reports 0 vulnerabilities.

## Open

- **L1.** Batch `run` is still best-effort. A later failure does not roll back drafts saved earlier in the same batch.
- **L2.** Printed amounts are still JSON numbers. Values inside normal currency range round-trip; very large cent amounts do not.
