# Implementation Plan: Draft Project Invoice

**Branch**: `001-draft-invoice` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-draft-invoice/spec.md`

## Summary

Implement the **Draft Project Invoice** capability as a self-contained, transport-agnostic TypeScript domain service layer (`InvoicingEngine`, `DraftInvoiceService`, `line-pricing-service`) backed by a swappable in-memory store (`InMemoryInvoicingStore`) and exposed via a thin JSON-in/JSON-out console CLI (`src/cli/`). The engine produces exact cent-reconciled draft invoices for hourly (`PRJ-A`, including fractional hours, write-downs, expense markup/tax, Bill Max overage adjustment, and post-tax retainer auto-application) and fixed-fee percent-complete (`PRJ-B`, including downward revision credits) contracts, saves drafts in `draft` status (superseding prior open drafts per project), and supports summary listing plus live-recalculated single-draft review prior to posting. Both a host platform and a public network API are explicitly out of scope (`ASSUMPTIONS.md` A23), but services, DTOs, error codes, and storage interfaces are shaped so either can embed or wrap the engine without rewriting domain logic.

## Technical Context

**Language/Version**: TypeScript 5.x (strict mode, ESM / NodeNext) on Node.js `v26.15.0` (compatible with Node `>= 22` LTS)

**Primary Dependencies**: Zero runtime dependencies (`dependencies: {}`); exact decimal arithmetic implemented with native `BigInt` (`src/lib/money.ts`). Dev dependencies: `typescript`, `vitest`, `tsx`, `@types/node`.

**Storage**: Strictly in-memory (`InMemoryInvoicingStore` implementing a narrow `InvoicingStore` interface); seeded from JSON (`fixture.json` or test scenario JSON); state resets on process restart. No database or disk persistence.

**Testing**: `vitest` — unit tests for every public method, fixture & JSON scenario pool tests (`tests/scenarios/`), and automated p99 latency benchmarks (`tests/performance/`).

**Target Platform**: Local Node.js CLI & embeddable TypeScript library module (macOS/Linux/Windows).

**Project Type**: Embeddable domain library + thin console/bash CLI (host platform and public network API explicitly out of scope per `ASSUMPTIONS.md` A23).

**Performance Goals**: Every public engine call (`draftInvoice`, `listDrafts`, `getDraft`) completes under `200 ms` at `p99` for fixture-scale and 1,000-entry stress datasets.

**Constraints**: Exact decimal / integer-cent arithmetic rounded half-away-from-zero to 2 decimal places (`$0.01`); zero floating-point money math; strict JSON I/O; console-only UI; printed reconciliation invariants (`subtotal === sum(lines)`, `total === subtotal + tax`, `amount_due === total - retainer_applied`) enforced by construction and runtime verification.

**Scale/Scope**: Single-workspace in-memory engine designed for fixture-scale (~10–100 entries) up to stress-tested 1,000+ entries per project billing period; Feature `001` covers drafting, listing drafts, and reviewing drafts (posting, voiding, and period closing follow as modular features `002+`).

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design against `.specify/memory/constitution.md` v2.0.0.*

| Gate | Requirement | Pre-Research | Post-Design | Evidence in Plan / Artifacts |
|------|-------------|--------------|-------------|------------------------------|
| **I. In-Memory Data Only** | In-memory datastore only; no DB/disk persistence; restart resets state; JSON seed only | PASS | PASS | `InMemoryInvoicingStore` (`src/store/in-memory-store.ts`), seeded via `InvoicingEngine.fromJson()` |
| **II. Monetary Precision (2 dp)** | Exact decimal/integer arithmetic, no binary floats, half-up to `$0.01`, printed total = sum(lines) + tax | PASS | PASS | BigInt exact decimal + `Cents` module (`src/lib/money.ts`); `research.md` Decision 1; `data-model.md` §3 invariants |
| **III. TypeScript, Simple & Documented** | TypeScript only, clear modules, explicit domain types, JSDoc on public methods & money helpers | PASS | PASS | Zero runtime deps, small focused files in `src/{domain,lib,store,services,cli}`, JSDoc mandated on exports |
| **IV. Performance Budget (p99 < 200 ms)** | All public engine calls `< 200 ms` p99, verified by automated measurement | PASS | PASS | O(N) in-memory BigInt computation + automated benchmark in `tests/performance/draft-invoice.perf.test.ts` |
| **V. Console / Bash as Sole UI** | CLI only; no web/desktop/TUI; core callable without CLI | PASS | PASS | Thin `src/cli/index.ts` adapter wrapping embeddable `InvoicingEngine` library |
| **VI. Unit Tests for Every Public Method** | Unit tests for all public methods + acceptance/scenario pool | PASS | PASS | `tests/unit/` per module + `tests/scenarios/` JSON fixture pool (`PRJ-A`, `PRJ-B`, edge cases) |
| **VII. JSON Inputs and Outputs** | JSON in/out for CLI & typed JSON DTOs in-process; documented schemas | PASS | PASS | `contracts/draft-invoice-service.contract.md` defines exact request/response/error JSON contracts |
| **Fixture Rules (Binding)** | Total = printed lines + tax; retainer auto-apply via `client.retainer_auto_apply`; no closed-period post | PASS | PASS | Enforced in `line-pricing-service.ts` & `draft-invoice-service.ts`; drafting performs no posting |
| **Scope & Embeddability (`ASSUMPTIONS.md` A23)** | Services embeddable for future platform/public API; platform & public API out of scope now | PASS | PASS | Transport-agnostic `ServiceResult<T>`, typed `EngineErrorCode`, injectable `InvoicingStore`; no HTTP server |

**Gate Result**: ALL PASS (0 violations).

## Project Structure

### Documentation (this feature)

```text
specs/001-draft-invoice/
├── plan.md                                      # This file (/speckit-plan output)
├── research.md                                  # Phase 0 technical decisions
├── data-model.md                                # Phase 1 entities, types, invariants
├── quickstart.md                                # Phase 1 end-to-end validation guide
├── contracts/
│   └── draft-invoice-service.contract.md        # Phase 1 JSON service & CLI contracts
├── checklists/
│   └── requirements.md                          # Spec quality checklist (16/16 passing)
└── tasks.md                                     # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
package.json
tsconfig.json
vitest.config.ts

src/
├── index.ts                        # Public library barrel exports (platform/API embed entrypoint)
├── domain/
│   ├── types.ts                    # JSON-serializable entities, DTOs, request/response types
│   └── errors.ts                   # EngineErrorCode, EngineError, ServiceResult<T> helpers
├── lib/
│   ├── money.ts                    # Exact BigInt decimal arithmetic, Cents, symmetric half-up round2
│   └── dates.ts                    # Strict ISO YYYY-MM-DD validation & inclusive range checks
├── store/
│   ├── invoicing-store.ts          # Narrow storage interface (swappable by future host platform)
│   └── in-memory-store.ts          # Concrete in-memory datastore (defensive cloning, INV seq IDs)
├── services/
│   ├── line-pricing-service.ts     # Pure pricing: pecking order, Bill Max overage, fixed-fee, tax, retainer
│   ├── draft-invoice-service.ts    # draftInvoice, listDrafts, getDraft + live recalculation pipeline
│   └── invoicing-engine.ts         # Embeddable facade composing store + services
└── cli/
    └── index.ts                    # Thin bash/console JSON-in/JSON-out adapter (draft, list-drafts, get-draft, run)

tests/
├── unit/
│   ├── money.test.ts               # Exact decimal ops, half-up rounding, negative symmetry, reconciliation
│   ├── dates.test.ts               # ISO validation, leap years, invalid dates, inclusive boundaries
│   ├── in-memory-store.test.ts     # Load/clone isolation, sequential IDs, draft replacement, queries
│   ├── line-pricing-service.test.ts# Labor/expense pecking order, write-downs, overage, fixed-fee, tax, retainer
│   ├── draft-invoice-service.test.ts# Every public method + all edge cases & live recalculation
│   └── invoicing-engine.test.ts    # Facade methods + CLI JSON dispatch smoke tests
├── scenarios/
│   ├── fixtures/                   # Reusable JSON scenario fixtures (alongside root fixture.json)
│   │   ├── multi-expense-tax.json
│   │   ├── bill-max-exhausted.json
│   │   ├── retainer-variants.json
│   │   └── fixed-fee-variants.json
│   └── draft-scenarios.test.ts     # Golden tests for root fixture.json (PRJ-A, PRJ-B) + scenario pool
└── performance/
    └── draft-invoice.perf.test.ts  # p99 < 200ms verification on fixture & 1,000-entry stress dataset
```

**Structure Decision**: Single-project TypeScript library with a strict layered separation (`domain` → `lib` → `store` → `services` → `cli`). The library core (`src/index.ts`, `src/services/*`, `src/store/invoicing-store.ts`, `src/domain/*`) has zero CLI or transport coupling so a future host platform or public HTTP API can import `InvoicingEngine` or individual services directly and plug in its own `InvoicingStore` implementation. Downstream modular features (`002-post-invoice`, `003-void-invoice`, `004-accounting-periods`) will add sibling services in `src/services/` and CLI commands in `src/cli/` without restructuring existing files.

## Complexity Tracking

No Constitution Check violations. All architectural choices are minimal and directly required by Constitution Principles I–VII and `ASSUMPTIONS.md` A23.
