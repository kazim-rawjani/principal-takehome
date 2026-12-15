# Plan: Ledgerline invoicing engine

**Date**: 2026-12-15

**Spec**: `spec.md`

**Status**: implemented

## Technical context

TypeScript, Node.js test runner, no runtime dependencies. State lives on `InvoicingEngine`. Money is integer cents with half-up rounding. The public surface is in-process methods: `loadFixture`, `acceptClientData`, `draft`, `draftRange`, `post`, `runUpTo`, `applyPayment`, `voidInvoice`, `closePeriod`, `restart`.

## Constitution check

| Principle | How the plan keeps it |
| --- | --- |
| Fixture rules bind | Printed total is asserted on every document. Retainer applies only when the flag is true. Post, payment, void, and `runUpTo` refuse a closed period. |
| Do not invent policy silently | Choices that were not in the sources are M-1 through M-18 in `ASSUMPTIONS.md` and the open questions in `DESIGN.md`. |
| Prove the money | Unit tests plus `scenarios/billing-cases.json`. `INV-1041`'s $4.54 tax is the rounding oracle. |
| In-memory, no UI | No database, no server, no UI. `restart` drops state. |
| Void is the correction | Duplicate ids throw. Void reverses journals; it does not edit March in place. |

## Project structure

```text
src/money.ts        cent rounding
src/types.ts        fixture and document shapes
src/engine.ts       draft, post, payment, void, close
src/main.ts         demo
test/               unit tests
scenarios/          billing cases
```

## Posting shape

Hourly or fee invoice:

- Debit `1200` for the total.
- Debit `4900` for write-downs and the labor overage.
- Credit `4000` for gross labor or fee.
- Credit `4100` for gross reimbursable expenses.
- Credit `2100` for tax.
- If a retainer applies: debit `2200`, credit `1200`.

Percent-complete credit: debit `4000`, credit `2300`.

Payment: debit `1100`, credit `1200`. Optional merchant fee: debit `6100`, credit `1100`.

Void: swap debit and credit on each original journal and date the new journals in the open period.
