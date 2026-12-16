# Quickstart Validation Guide: Draft Project Invoice (`001-draft-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md) | **Data Model**: [data-model.md](./data-model.md) | **Contracts**: [draft-invoice-service.contract.md](./contracts/draft-invoice-service.contract.md)

## Prerequisites

- Node.js `>= 22` (verified locally on `v26.15.0`)
- npm `>= 10` (verified locally on `11.21.3`)
- Repository root containing `fixture.json`

## Setup & Verification Commands (Post-Implementation)

```bash
# 1. Install dev dependencies (TypeScript, Vitest, tsx, @types/node)
npm install

# 2. Strict type check
npm run typecheck

# 3. Run all unit tests, fixture/scenario pool tests, and p99 latency benchmark
npm test
```

## End-to-End Validation Scenarios

### Scenario 1: Draft `PRJ-A` and `PRJ-B` for April 1–14, 2026, then List and Review Drafts

Run a single stateful in-memory session against `fixture.json` via the console CLI:

```bash
npm run cli -- run --fixture fixture.json --input '[
  {"command":"draft","payload":{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"draft","payload":{"project_id":"PRJ-B","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"list-drafts","payload":{}},
  {"command":"get-draft","payload":{"invoice_id":"INV-1042"}},
  {"command":"get-draft","payload":{"invoice_id":"INV-1043"}}
]'
```

**Expected Outcomes**:

1. **`INV-1042` (`PRJ-A`, Hourly + Bill Max + Write-Downs + Tax + Retainer)**:
   - `8` labor lines (`TE-0401`–`TE-0408`): `$50.00 + $50.00 + $50.00 + $375.00 + $218.75 + $300.00 + $56.25 + $112.50 = $1,212.50`
     - `TE-0406` prints net effective `rate: 100.00`, `quantity: 3`, `amount: 300.00` (`taxable: false`)
   - `1` overage adjustment line: `kind: "overage_adjustment"`, `amount: -612.50`, `taxable: false` (net labor = `$600.00` remaining headroom)
   - `3` expense lines (`EX-0401`–`EX-0403`): `$44.00 + $79.20 + $132.00 = $255.20` (`taxable: true`)
     - `EX-0402` prints net effective `rate: 79.20`, `quantity: 1`, `amount: 79.20`
   - `subtotal: 855.20` (exact sum of all `12` printed lines)
   - `tax: 21.05` (`round2(255.20 × 8.25%)`)
   - `total: 876.25` (`855.20 + 21.05`)
   - `retainer_applied: 500.00` (`CL-100` has `retainer_auto_apply: true`, `retainer_balance: 500.00`)
   - `amount_due: 376.25` (`876.25 − 500.00`)
   - `status: "draft"`

2. **`INV-1043` (`PRJ-B`, Fixed Fee Downward Revision Credit)**:
   - `1` fixed-fee line: `kind: "fixed_fee"`, `amount: -2500.00`, `taxable: false` (`55%` of `$50,000` = `$27,500` minus `$30,000` billed)
   - `subtotal: -2500.00`, `tax: 0.00`, `total: -2500.00`
   - `retainer_applied: 0.00` (retainer never applies to negative/credit invoices)
   - `amount_due: -2500.00`
   - `status: "draft"`

3. **`list-drafts`**:
   - Returns `2` summaries (`INV-1042` with `line_count: 12`, `INV-1043` with `line_count: 1`).
   - Excludes posted invoice `INV-1041`.

4. **`get-draft`**:
   - Returns full itemized `INV-1042` and `INV-1043` dynamically recalculated from live state.
   - Calling `get-draft` with `"INV-1041"` returns `{ ok: false, error: { code: "INVOICE_NOT_DRAFT", ... } }`.

### Scenario 2: Non-Mutation & Live Recalculation Proof (Automated Tests)

- After drafting `PRJ-A` and `PRJ-B`, all April `time_entries` and `expenses` remain `status: "unbilled"`, `CL-100.retainer_balance` remains `500.00`, `PRJ-A.labor_billed_to_date` remains `9400.00`, and `PRJ-B.billed_to_date` remains `30000.00`.
- When client retainer balance is subsequently reduced in memory (simulating another invoice posting) and `listDrafts` / `getDraft("INV-1042")` is invoked, `retainer_applied` and `amount_due` automatically reflect the updated live balance.

### Scenario 3: Performance Gate Proof (Constitution IV)

- Run `npm test` (includes `tests/performance/draft-invoice.perf.test.ts`): executes 200 iterations of `draftInvoice`, `listDrafts`, and `getDraft` on fixture data and on a 1,000-entry synthetic stress project, asserting `p99 < 200 ms`.
