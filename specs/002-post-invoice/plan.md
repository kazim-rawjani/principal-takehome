# Implementation Plan: Post an Invoice

**Branch**: `002-post-invoice` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-post-invoice/spec.md`

## Summary

Implement the **Post an Invoice** capability as modular TypeScript services (`journal-builder-service.ts` and `post-invoice-service.ts`) composed into the existing embeddable `InvoicingEngine` facade, backed by an atomic commit seam on `InvoicingStore` / `InMemoryInvoicingStore` and exposed through thin JSON CLI commands (`post`, `get-invoice`, `list-journals`, and batch `run`). Posting validates open accounting periods and chart-of-accounts membership, recalculates the draft against live state via the shared draft-computation pipeline, generates strictly balanced double-entry journal entries (`JE-<suffix>-1` and optional retainer `JE-<suffix>-2`) in exact `bigint` integer cents (`$0.01`), atomically transitions the draft invoice to `posted` while updating source `billed` statuses, project billed totals, and client retainer balances, and proves complete cross-ledger money reconciliation through comprehensive unit, scenario, and `p99 < 200 ms` performance tests.

## Technical Context

**Language/Version**: TypeScript 5.8 (strict mode, ESM / NodeNext) on Node.js `v26.15.0` (compatible with Node `>= 22` LTS)

**Primary Dependencies**: Zero runtime dependencies (`dependencies: {}`); reuses existing `BigInt` exact decimal / `Cents` arithmetic (`src/lib/money.ts`) and strict ISO calendar date helpers (`src/lib/dates.ts`). Dev dependencies: `typescript`, `vitest`, `tsx`, `@types/node`.

**Storage**: Strictly in-memory (`InMemoryInvoicingStore` implementing the swappable `InvoicingStore` interface); extended to store and validate `accounting_periods`, `chart_of_accounts`, and `journal_entries` (optional at load for `001` backward compatibility) and execute `commitPostedInvoice(...)` atomically in memory. No database or disk persistence.

**Testing**: `vitest` — unit tests for every new/updated public method (`journal-builder-service`, `post-invoice-service`, `in-memory-store`, `invoicing-engine`), comprehensive JSON reconciliation scenario suite (`tests/scenarios/post-scenarios.test.ts` + new scenario fixtures), and automated `p99 < 200 ms` latency benchmark (`tests/performance/post-invoice.perf.test.ts`).

**Target Platform**: Local Node.js CLI & embeddable TypeScript library module (macOS/Linux/Windows).

**Project Type**: Embeddable domain library + thin console/bash CLI (host platform and public network API explicitly out of scope per `ASSUMPTIONS.md` A23).

**Performance Goals**: Every public engine call (`postInvoice`, `getInvoice`, `listJournalEntries`) completes under `200 ms` at `p99` on fixture-scale datasets and 1,000-line stress drafts.

**Constraints**: Exact decimal / integer-cent arithmetic (`$0.01` quantum, symmetric half-up); zero floating-point money math; strict JSON I/O; console-only UI; binding fixture rules enforced (printed total = lines + tax, automatic retainer via `client.retainer_auto_apply`, nothing posted into a closed accounting period); atomic failure with zero partial mutations; confirmed accounting rules (`Dr 4000 / Cr 2300` for negative-total fixed-fee credits, printed net amounts to `4000`/`4100` with `4900` reserved for Bill Max overages, live recalculation at post time).

**Scale/Scope**: Single-workspace in-memory engine supporting fixture-scale (~10–100 entries) up to 1,000+ lines per posted invoice; Feature `002` covers posting saved drafts, producing balanced journals, inspecting posted invoices/journals, and proving cross-ledger money reconciliation (voiding `INV-1041`, period closing commands, and payments/merchant fees `1100`/`6100` remain out of scope for downstream specs `003+`).

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design against `.specify/memory/constitution.md` v2.0.0.*

| Gate | Requirement | Pre-Research | Post-Design | Evidence in Plan / Artifacts |
|------|-------------|--------------|-------------|------------------------------|
| **I. In-Memory Data Only** | In-memory datastore only; no DB/disk persistence; restart resets state; JSON seed only | PASS | PASS | `InMemoryInvoicingStore` extended in memory with `accounting_periods`, `chart_of_accounts`, `journal_entries`, and atomic `commitPostedInvoice` |
| **II. Monetary Precision (2 dp)** | Exact decimal/integer arithmetic, no binary floats, half-up to `$0.01`, printed total = sum(lines) + tax | PASS | PASS | `journal-builder-service.ts` computes all debits/credits strictly from `Cents` (`bigint`) on finalized 2 dp lines & tax; `research.md` Decision 1 |
| **III. TypeScript, Simple & Documented** | TypeScript only, clear modules, explicit domain types, JSDoc on public methods & helpers | PASS | PASS | Zero runtime deps; small sibling services (`journal-builder-service.ts`, `post-invoice-service.ts`), typed `JournalEntry`/`JournalLine`, JSDoc on all exports |
| **IV. Performance Budget (p99 < 200 ms)** | All public engine calls `< 200 ms` p99, verified by automated measurement | PASS | PASS | O(N) in-memory live computation + journal build + commit; automated benchmark in `tests/performance/post-invoice.perf.test.ts` |
| **V. Console / Bash as Sole UI** | CLI only; no web/desktop/TUI; core callable without CLI | PASS | PASS | Thin `src/cli/index.ts` commands (`post`, `get-invoice`, `list-journals`, batch `run`) delegating directly to `InvoicingEngine` |
| **VI. Unit Tests for Every Public Method** | Unit tests for all public methods + acceptance/scenario pool proving money & period rules | PASS | PASS | `tests/unit/journal-builder-service.test.ts`, `tests/unit/post-invoice-service.test.ts`, updated store/engine unit tests, `tests/scenarios/post-scenarios.test.ts` |
| **VII. JSON Inputs and Outputs** | JSON in/out for CLI & typed JSON DTOs in-process; documented schemas | PASS | PASS | `contracts/post-invoice-service.contract.md` documents exact JSON request/response/error contracts for `postInvoice`, `getInvoice`, `listJournalEntries`, and CLI |
| **Fixture Rules (Binding)** | Total = printed lines + tax; retainer auto-apply via `client.retainer_auto_apply`; **nothing posted into closed period** | PASS | PASS | Open-period validation in `post-invoice-service.ts` rejects closed (`2026-03`) and unconfigured periods atomically before any write |
| **Scope & Embeddability (`ASSUMPTIONS.md` A23)** | Services embeddable for future platform/public API; platform & public API out of scope now | PASS | PASS | Transport-agnostic `ServiceResult<T>`, typed error codes, single transactional `commitPostedInvoice` seam on `InvoicingStore` |

**Gate Result**: ALL PASS (0 violations).

## Project Structure

### Documentation (this feature)

```text
specs/002-post-invoice/
├── plan.md                                     # This file (/speckit-plan output)
├── research.md                                 # Phase 0 technical & accounting decisions
├── data-model.md                               # Phase 1 ledger entities, DTOs, invariants
├── quickstart.md                               # Phase 1 end-to-end validation guide
├── contracts/
│   └── post-invoice-service.contract.md        # Phase 1 JSON service & CLI contracts
├── checklists/
│   └── requirements.md                         # Spec quality checklist (16/16 passing)
└── tasks.md                                    # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
src/
├── index.ts                              # Update: export new posting types, services, and journal helpers
├── domain/
│   ├── types.ts                          # Update: add JournalLine, JournalEntry, PostInvoice/GetInvoice/ListJournalEntries DTOs, CliBatchCommand variants
│   └── errors.ts                         # Update: add INVOICE_NOT_FOUND, ACCOUNTING_PERIOD_CLOSED, ACCOUNTING_PERIOD_NOT_FOUND, ACCOUNT_NOT_FOUND, EMPTY_DRAFT, JOURNAL_ENTRY_CONFLICT
├── lib/
│   ├── money.ts                          # Existing: reused for exact Cents debit/credit/balance math
│   └── dates.ts                          # Existing: reused for posting_date and period [start, end] checks
├── store/
│   ├── invoicing-store.ts                # Update: add accounting period, account, journal queries + atomic commitPostedInvoice
│   └── in-memory-store.ts                # Update: store/validate periods, chart_of_accounts, journal_entries; implement commitPostedInvoice & state snapshot
├── services/
│   ├── line-pricing-service.ts           # Existing: reused for pricing & invoice reconciliation invariants
│   ├── draft-invoice-service.ts          # Update: expose computeLiveDraftInvoice for shared post-time recalculation
│   ├── journal-builder-service.ts        # New: pure JE-1/JE-2 builder, balance verifier, trial-balance & cross-ledger reconciliation helpers
│   ├── post-invoice-service.ts           # New: postInvoice, getInvoice, listJournalEntries with period/account/atomicity guards
│   └── invoicing-engine.ts               # Update: compose PostInvoiceService and expose postInvoice, getInvoice, listJournalEntries
└── cli/
    └── index.ts                          # Update: add post, get-invoice, list-journals single commands & batch run dispatch

tests/
├── unit/
│   ├── journal-builder-service.test.ts   # New: every account mapping, positive/credit/mixed/zero-total JEs, reconciliation verifiers
│   ├── post-invoice-service.test.ts      # New: postInvoice, getInvoice, listJournalEntries + all guard/error/atomicity cases
│   ├── in-memory-store.test.ts           # Update: period/account/journal loading validation + commitPostedInvoice atomicity
│   └── invoicing-engine.test.ts          # Update: facade posting methods + CLI post/get-invoice/list-journals/run tests
├── scenarios/
│   ├── fixtures/
│   │   ├── post-shared-retainer.json     # New: two projects sharing one client retainer posted sequentially
│   │   ├── post-mixed-fixed-fee.json     # New: fixed-fee credit + taxable expenses (both negative & positive net totals)
│   │   └── post-zero-and-edge-cases.json # New: exhausted Bill Max ($0 net), 100% write-down ($0 lines), missing account, closed period
│   └── post-scenarios.test.ts            # New: golden fixture.json PRJ-A & PRJ-B (both orders, trial balance with INV-1041) + full money reconciliation suite
└── performance/
    └── post-invoice.perf.test.ts         # New: p99 < 200ms benchmark for postInvoice, getInvoice, listJournalEntries (fixture + 1,000-line stress)
```

**Structure Decision**: Extend the existing single-project layered architecture (`domain` → `lib` → `store` → `services` → `cli`) cleanly by adding `journal-builder-service.ts` and `post-invoice-service.ts` as focused sibling modules under `src/services/` and adding one atomic `commitPostedInvoice` seam to `InvoicingStore`. This preserves 100% backward compatibility with `001-draft-invoice` while keeping the core embeddable and ready for downstream features (`003-void-invoice`, `004-accounting-periods`).

## Complexity Tracking

No Constitution Check violations. All additions are minimal, directly required by `spec.md` and Constitution Principles I–VII, and reuse existing `001-draft-invoice` primitives without introducing external dependencies or architectural layers.
