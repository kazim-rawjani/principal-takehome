# Module: Draft invoice

**Status**: implemented. See `ASSUMPTIONS.md` M-1, M-2, M-3, M-5.

**Sources**: README “draft an invoice”; fixture projects, time, expenses, tax, retainer.

## In scope once unblocked

A draft for one project and an inclusive date range, with lines, subtotal, tax, retainer applied, and amount due.

Required calls named by the README: PRJ-A and PRJ-B, 2026-04-01 through 2026-04-14.

Stated pricing facts:

- PRJ-A is hourly. Bill max 10000.00 applies to labor only. Expenses bill outside the cap. `labor_billed_to_date` is 9400.00.
- PRJ-B fee is 50000.00, billed by percent complete. Billed percent is 60. Current percent is 55, set 2026-04-13. Billed to date is 30000.00.
- Expense markup comes from the expense. Tax rate is 8.25% and applies to expenses only.
- Some time entries and expenses have `write_down_pct`.
- Client `CL-100` has `retainer_auto_apply` true and `retainer_balance` 500.00.

## NEEDS CLARIFICATION

- Lines the client sees when labor exceeds the bill max.
- Lines the client sees when `write_down_pct` is set, and whether write-down is applied before or after markup and before or after the cap.
- The PRJ-B document and amount when current percent is below billed percent.
- Which draft receives the retainer, and whether application can be partial.
- Whether 500.00 is the balance after the 200.00 already applied on `INV-1041`.
- Rounding of fractional hours and of tax amounts other than the stored 4.54 on `INV-1041`.

## Not specified here

Day-change invoicing and run-up-to-date. See `05-periods-currency-input.md`.
