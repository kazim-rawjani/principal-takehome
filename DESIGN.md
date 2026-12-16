# DESIGN — Ledgerline Invoicing Engine

## 1. Overview & Design Goals

Ledgerline is an embeddable, zero-runtime-dependency TypeScript invoicing engine with a thin JSON-in/JSON-out console CLI (`src/cli/index.ts`). It implements invoice drafting, live pre-post review, open-period posting, and double-entry general ledger journal generation entirely in memory.

Four architectural invariants govern the module:

1. **Exact cent arithmetic, zero binary floats** — All monetary math uses a native `BigInt` base-10 decimal representation rounded half-away-from-zero to `$0.01` (`Cents`).
2. **Printed invoice math reconciles 1-to-1 with the GL** — Every invoice enforces `subtotal === sum(lines)`, `total === subtotal + tax`, and `amount_due === total - retainer_applied`, and every posted journal entry derives strictly from those finalized 2 dp values.
3. **Embeddable core, swappable storage** — Domain services are transport-agnostic, return typed `ServiceResult<T>` envelopes (`EngineErrorCode`), and depend only on a narrow `InvoicingStore` interface so a future host platform or HTTP/RPC API can mount them without changing domain logic.
4. **Fast synchronous execution** — Every public call holds `p99 < 200 ms` across both fixture-scale and 1,000-entry stress workloads.

---

## 2. Module Architecture

```text
  Console / Bash CLI (src/cli/index.ts)          Host Platform / Tests (src/index.ts)
         │  JSON stdin/args → JSON stdout                       │  typed DTOs
         └──────────────────────────┬───────────────────────────┘
                                    ▼
                     InvoicingEngine (Facade)
              src/services/invoicing-engine.ts
                    ┌───────────────┴────────────────┐
                    ▼                                ▼
         DraftInvoiceService                PostInvoiceService
     (draft, listDrafts, getDraft,     (postInvoice, getInvoice,
      shared computeLiveDraftInvoice)   listJournalEntries)
            │                                │              │
            ▼                                ▼              │
    line-pricing-service          journal-builder-service   │
    (pure pricing, overage,       (pure JE-1/JE-2 builder,  │
     fixed-fee, tax, retainer)     trial balance, 7-check   │
                                   cross-ledger verifier)   │
                    └───────────────┬───────────────────────┘
                                    ▼
                   InvoicingStore (Interface)
                 src/store/invoicing-store.ts
                                    │
                                    ▼
                  InMemoryInvoicingStore
                 src/store/in-memory-store.ts
          (workspace validation, defensive cloning,
           BigInt INV sequence, atomic commitPostedInvoice)
                                    │
                    ┌───────────────┴───────────────┐
                    ▼                               ▼
           src/lib/{money,dates}.ts        src/domain/{types,errors}.ts
```

- **Shared live calculation pipeline**: `draftInvoice`, `listDrafts`, `getDraft`, and `postInvoice` all invoke `DraftInvoiceService.computeLiveDraftInvoice`. Saved drafts store lightweight metadata (`id`, `project_id`, `invoice_date`, `billing_period`), while reads and posts recalculate against live store state—preventing stale drafts and guaranteeing sequential multi-project posting never over-applies a shared client retainer.
- **Single transactional commit seam**: `PostInvoiceService` completes all validation and invariant checks before calling `InvoicingStore.commitPostedInvoice(payload)`. `InMemoryInvoicingStore` executes a two-phase validate-then-mutate synchronous commit, mirroring a single SQL transaction if a host platform later swaps in a relational store.
- **Defensive isolation**: `InMemoryInvoicingStore` validates workspace JSON up front (`fromWorkspaceData`), rejects duplicate/conflicting IDs and overlapping accounting periods, tracks invoice IDs with a `bigint` counter (`INV-1042`, ...), and deep-clones inputs/outputs so callers cannot mutate internal state.

---

## 3. Key Technical & Accounting Decisions

| Area | Decision | Rationale |
|------|----------|-----------|
| **Money & Dates** | Base-10 `Decimal { coef: bigint, scale: number }` + integer `Cents` (`src/lib/money.ts`); symmetric half-away-from-zero (`round(-x) === -round(x)`). Strict `YYYY-MM-DD` string validation (`src/lib/dates.ts`). | Eliminates IEEE-754 rounding drift (e.g., `0.333333 × 150 = 49.99995 → $50.00`) and JS `Date` UTC/local off-by-one bugs with zero external dependencies. |
| **Line Pecking Order** | Labor: `round2(hours × bill_rate × (1 − wd%))`. Expense: `round2(cost × (1 + mu%) × (1 − wd%))`. Written-down lines print net rate/amount directly. | Matches `INV-1041` (`EX-0301`: `$50 × 1.10 = $55.00`). Write-downs represent concessions on billable value (post-markup), not raw cost. |
| **Sales Tax** | Computed once on the sum of printed 2 dp taxable lines: `round2(sum(taxable_lines) × rate_pct / 100)`. Labor is always non-taxable. | Prevents per-line penny drift across multiple taxable expenses while keeping printed `total === subtotal + tax` exact. |
| **Bill Max (NTE)** | Show full labor lines plus one negative non-taxable `overage_adjustment` line when period labor exceeds `max(0, bill_max.amount − labor_billed_to_date)`. Expenses bill outside the cap. | Gives clients full transparency into hours worked while enforcing the labor cap on `amount_due` and `labor_billed_to_date`. |
| **Fixed-Fee Revisions** | `delta = round2(fee × pct_current / 100) − billed_to_date`. When `pct_current < pct_billed` (`PRJ-B`: 60% → 55%), emit a negative `fixed_fee` credit line. | Treats project `percent_complete_current` as authoritative and aligns cumulative billed revenue with earned progress. |
| **Retainer Auto-Apply** | Governed exclusively by `client.retainer_auto_apply`; applies post-tax (`min(retainer_balance, total)`) only when `total > 0`. | Matches `INV-1041` (`JE-1041-2` credits `1200` after tax) and avoids applying retainer to credit invoices. Omitted `retainer_balance` defaults to `0`. |
| **Chart-of-Accounts Posting** | `JE-<id>-1`: `labor`/`fixed_fee` → `4000` (Cr if `>0`, Dr if `<0`); `overage_adjustment` → `4900` (Dr); `expense` → `4100` (Cr); `tax` → `2100` (Cr); `total > 0` → `1200` (Dr), `total < 0` → `2300` (Cr, avoiding negative AR). `JE-<id>-2` (if retainer `> 0`): `2200` Dr / `1200` Cr. | Mirrors `INV-1041` two-entry structure. Reserves `4900` strictly for Bill Max overages so net line amounts reconcile 1-to-1 with `4000`/`4100`. Zero-dollar lines are omitted; `$0.00` invoices emit `[]`. |
| **Period & Atomicity Guards** | Posting resolves `posting_date ?? draft.invoice_date`, requires an `"open"` period and valid COA accounts, and checks 7 cross-ledger invariants before committing. | Enforces binding rule *"nothing may be posted into a closed accounting period"* (`2026-03` rejected with `ACCOUNTING_PERIOD_CLOSED`) with zero partial mutations on failure. |

---

## 4. Worked Output on `fixture.json` (Apr 1–14, 2026)

| Invoice | Project | Lines & Totals | Posted Journal Entries (`2026-04-14`) | Post-Commit State |
|---------|---------|----------------|---------------------------------------|-------------------|
| **`INV-1042`** | `PRJ-A` (Hourly, `$10k` Bill Max, `$9.4k` prior) | Labor `$1,212.50` (`TE-0401..0408`), Overage `-$612.50`, Expenses `$255.20` (`EX-0401..0403`) → Subtotal `$855.20`, Tax `$21.05`, Total `$876.25`, Retainer `$500.00`, **Due `$376.25`** | **`JE-1042-1`** (`$1,488.75`): Dr `1200` `$876.25`, Dr `4900` `$612.50` / Cr `4000` `$1,212.50`, Cr `4100` `$255.20`, Cr `2100` `$21.05`<br>**`JE-1042-2`** (`$500.00`): Dr `2200` `$500.00` / Cr `1200` `$500.00` | `TE-0401..0408` & `EX-0401..0403` `billed`; `PRJ-A.labor_billed_to_date = $10,000.00`; `CL-100.retainer_balance = $0.00` |
| **`INV-1043`** | `PRJ-B` (Fixed-Fee `$50k`, 60% → 55%) | Fixed-fee credit `-$2,500.00` → Subtotal `-$2,500.00`, Tax `$0.00`, Total `-$2,500.00`, Retainer `$0.00`, **Due `-$2,500.00`** | **`JE-1043-1`** (`$2,500.00`): Dr `4000` `$2,500.00` / Cr `2300` `$2,500.00` (no `JE-1043-2`) | `PRJ-B.percent_complete_billed = 55`; `PRJ-B.billed_to_date = $27,500.00` |

Full workspace trial balance across all 5 journal entries (`JE-1041-1`, `JE-1041-2`, `JE-1042-1`, `JE-1042-2`, `JE-1043-1`): **Debits = Credits = `$5,748.29`**.

---

## 5. Scope, Cuts & Known Trade-Offs

- **Delivered**: `001-draft-invoice` (`draftInvoice`, `listDrafts`, `getDraft`) and `002-post-invoice` (`postInvoice`, `getInvoice`, `listJournalEntries`, double-entry journal generation, 7-invariant cross-ledger verifier, JSON CLI + batch `run`).
- **Cut for time box (with clean extension seams ready)**:
  - **Void `INV-1041` (`003-void-invoice`)**: Prioritized nailing exact pricing, posting, and full cross-ledger money reconciliation first. Voiding slots directly into the existing architecture as `VoidInvoiceService` + `InvoicingStore.commitVoidedInvoice` (post reversing JEs dated in an open period such as `2026-04-14`, restore `$200.00` retainer, unbill `TE-0301`/`TE-0302`/`EX-0301`, roll back `PRJ-A.labor_billed_to_date` from `$9,400` to `$8,400`, mark `INV-1041` `"voided"`).
  - **Period close & auto-close (`004-accounting-periods`)**, **Payments / merchant fees (`1100`/`6100`)**, **Host platform / HTTP API**, and **Persistent DB**: Explicitly deferred (`ASSUMPTIONS.md` A11, A19, A23).
- **Known minor trade-offs** (tracked in `REVIEW_LOG.md`):
  - JSON DTOs emit amounts as JS `number` (matching `fixture.json`); values within normal currency scale round-trip cleanly, whereas extreme amounts (`> Number.MAX_SAFE_INTEGER / 100`) would require string or integer-cent wire encoding.
  - CLI `run` executes batch commands sequentially without cross-command rollback if a later command fails.

---

## 6. Verification & Performance

Run `npm test` (Vitest) and `npm run typecheck` (`tsc --noEmit`):

- **12 test files, 99 passing tests** covering every public method on `InvoicingEngine`, `DraftInvoiceService`, `PostInvoiceService`, `line-pricing-service`, `journal-builder-service`, `InMemoryInvoicingStore`, `money`, `dates`, and `runCli`.
- **Scenario pool**: Golden `fixture.json` tests (both `PRJ-A`/`PRJ-B` posting orders + trial balance with `INV-1041`) plus 7 JSON scenario fixtures (`multi-expense-tax`, `bill-max-exhausted`, `fixed-fee-variants`, `retainer-variants`, `post-shared-retainer`, `post-mixed-fixed-fee`, `post-zero-and-edge-cases`).
- **Performance gate**: `tests/performance/{draft,post}-invoice.perf.test.ts` assert `p99 < 200 ms` over fixture-scale and 1,000-entry stress datasets.

---

## 7. Open Questions for Product & Accounting Before Shipping

1. **Write-down GL presentation (`4000`/`4100` vs. `4900`)**: Should line-level write-downs (`TE-0406`, `EX-0402`) post gross revenue to `4000`/`4100` with a separate contra-revenue debit to `4900` for realization reporting, or post at printed net line amounts as currently implemented?
2. **Tax & write-down pecking order**: Confirm that write-downs always apply *after* expense markup and that sales tax is rounded once at the invoice taxable-subtotal level (vs. per line) for the target tax jurisdiction.
3. **Downward fixed-fee revisions (`PRJ-B`, 60% → 55%)**: Should a percent-complete reduction automatically issue a client-facing credit (`Cr 2300`), require PM/Controller approval, or hold as an internal adjustment offset against future billing?
4. **Shared client retainer & credit (`2300`) allocation**: When multiple projects for one client are billed together, should retainer follow posting order, oldest-invoice-first, or explicit operator allocation? Should `2300` Unapplied Client Credits auto-apply to subsequent invoices like retainers?
5. **Bill Max client presentation**: Confirm clients should see full labor lines plus a negative "Bill Max overage adjustment" line rather than silently capping individual labor lines.
6. **Closed-period void policy**: Confirm reversing entries date to `today` (or first open period) when voiding a closed-period invoice like `INV-1041`, whether unbilled March entries may be re-billed into April, and how voiding interacts with already-collected payments/merchant fees (`1100`/`6100`) once payments are added.
