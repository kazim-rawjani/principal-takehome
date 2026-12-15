# Module: Void INV-1041

**Status**: implemented. Open-period reversal. Retainer returns to 700.00 under M-4.

**Sources**: README item 3; `PROMPTS.md` item 6; fixture invoice, journals, billed rows, period 2026-03.

## Stated

Void `INV-1041`. Everything it did must be undone. Void is the correction the prompts allow. Period 2026-03 is closed, and nothing may be posted into a closed period.

## Effects visible on the fixture

- Invoice `INV-1041` status `posted`, date 2026-03-18, project PRJ-A, client CL-100.
- Lines: `TE-0301` 600.00 labor, `TE-0302` 400.00 labor, `EX-0301` 55.00 expense.
- Subtotal 1055.00, tax 4.54, total 1059.54, retainer applied 200.00, amount due 859.54, payments empty.
- `TE-0301`, `TE-0302`, and `EX-0301` are `billed` and point at `INV-1041`.
- PRJ-A `billed_history` includes `{ "invoice_id": "INV-1041", "labor": 1000.00 }`.
- `labor_billed_to_date` is 9400.00, which includes that 1000.00.
- Journals `JE-1041-1` and `JE-1041-2`.

## NEEDS CLARIFICATION

How the undo is recorded so that March receives no new posting. The sources do not choose among a reversal dated in an open period, deletion of the March journals, or an exception that posts into the closed period.

The resulting retainer balance is also unstated, because the fixture does not say whether 500.00 is before or after the 200.00 application.
