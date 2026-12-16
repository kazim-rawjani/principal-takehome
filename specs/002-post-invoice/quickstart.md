# Quickstart Validation Guide: Post an Invoice (`002-post-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md) | **Data Model**: [data-model.md](./data-model.md) | **Contracts**: [post-invoice-service.contract.md](./contracts/post-invoice-service.contract.md)

## Prerequisites

- Node.js `>= 22` (verified locally on `v26.15.0`)
- npm `>= 10`
- Repository root containing `fixture.json`

## Setup & Verification Commands (Post-Implementation)

```bash
# 1. Strict TypeScript check
npm run typecheck

# 2. Run all unit tests, reconciliation scenario suites, and p99 latency benchmarks
npm test
```

## End-to-End Validation Scenarios

### Scenario 1: Draft & Post `PRJ-A` (`INV-1042`) and `PRJ-B` (`INV-1043`) on `fixture.json`

Run a single stateful in-memory CLI session:

```bash
npm run cli -- run --fixture fixture.json --input '[
  {"command":"draft","payload":{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"draft","payload":{"project_id":"PRJ-B","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"post","payload":{"invoice_id":"INV-1042"}},
  {"command":"post","payload":{"invoice_id":"INV-1043"}},
  {"command":"list-drafts","payload":{}},
  {"command":"list-journals","payload":{}}
]'
```

**Expected Outcomes**:

1. **Post `INV-1042` (`PRJ-A`, Hourly + Bill Max + Write-Downs + Tax + Retainer)**:
   - `invoice.status === "posted"`, totals identical to reviewed draft (`subtotal: 855.20`, `tax: 21.05`, `total: 876.25`, `retainer_applied: 500.00`, `amount_due: 376.25`).
   - `JE-1042-1` (dated `2026-04-14`, balanced at `$1,488.75`):
     - Debits: `1200` `$876.25`, `4900` `$612.50`
     - Credits: `4000` `$1,212.50`, `4100` `$255.20`, `2100` `$21.05`
   - `JE-1042-2` (dated `2026-04-14`, balanced at `$500.00`):
     - Debit: `2200` `$500.00` / Credit: `1200` `$500.00`
   - Sub-ledger & balances: `TE-0401`..`TE-0408` and `EX-0401`..`EX-0403` marked `billed` with `invoice_id: "INV-1042"`; `PRJ-A.labor_billed_to_date === 10000.00`; `CL-100.retainer_balance === 0`.

2. **Post `INV-1043` (`PRJ-B`, Fixed-Fee Downward Revision Credit)**:
   - `invoice.status === "posted"`, totals identical to reviewed draft (`subtotal: -2500.00`, `tax: 0`, `total: -2500.00`, `retainer_applied: 0`, `amount_due: -2500.00`).
   - `JE-1043-1` (dated `2026-04-14`, balanced at `$2,500.00`):
     - Debit: `4000` `$2,500.00` / Credit: `2300` `$2,500.00`
   - No retainer journal entry (`JE-1043-2` omitted).
   - Project state: `PRJ-B.percent_complete_billed === 55`, `PRJ-B.billed_to_date === 27500.00`.

3. **Open Drafts & Full Workspace Trial Balance**:
   - `list-drafts` returns `[]` (both drafts transitioned to `posted`).
   - `list-journals` returns `5` entries (`JE-1041-1`, `JE-1041-2`, `JE-1042-1`, `JE-1042-2`, `JE-1043-1`), with total workspace Debits === total workspace Credits (`$5,748.29`).

### Scenario 2: Closed Accounting Period Rejection (Binding Fixture Rule #3)

```bash
npm run cli -- run --fixture fixture.json --input '[
  {"command":"draft","payload":{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"post","payload":{"invoice_id":"INV-1042","posting_date":"2026-03-18"}}
]'
```

- Returns `ok: false` with `error.code === "ACCOUNTING_PERIOD_CLOSED"`.
- `INV-1042` remains `"draft"`, no journal entries are appended, and all source entries/balances remain unchanged.

### Scenario 3: Shared Client Retainer Sequential Posting & Reconciliation (Automated Tests)

- Draft two positive invoices (`$300.00` and `$400.00`) for one client with `$500.00` retainer (`retainer_auto_apply: true`).
- Post Draft 1 (`$300.00` retainer applied, balance `$200.00`) then post Draft 2 (live-recalculated to `$200.00` retainer applied, `$200.00` amount due, balance `$0.00`).
- Verify total `2200` Debits (`$500.00`) === retainer balance decrease and net `1200` Debits (`$200.00`) === total `amount_due`.

### Scenario 4: Performance Gate Proof (Constitution IV)

- Run `npm test` (includes `tests/performance/post-invoice.perf.test.ts`): asserts `p99 < 200 ms` for `postInvoice`, `getInvoice`, and `listJournalEntries` across fixture-scale and 1,000-line stress drafts.
