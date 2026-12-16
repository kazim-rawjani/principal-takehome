---

description: "Actionable, dependency-ordered task list for Draft Project Invoice (001-draft-invoice)"
---

# Tasks: Draft Project Invoice (`001-draft-invoice`)

**Input**: Design documents from `/specs/001-draft-invoice/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/draft-invoice-service.contract.md`, `quickstart.md`

**Tests**: Required by Constitution Principle VI (unit tests for every public method + fixture-style scenario pool) and Constitution Principle IV (automated `p99 < 200 ms` latency benchmark).

**Organization**: Tasks are grouped by user story (`US1`–`US5`) so each story is independently implementable, testable, and verifiable as a clean increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps task to its user story (`[US1]`–`[US5]`); omitted in Setup, Foundational, and Polish phases
- All file paths are repository-relative (`src/`, `tests/`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the TypeScript ESM project, test runner, and layered source/test directory structure.

- [X] T001 Initialize Node.js TypeScript ESM package with zero runtime dependencies, devDependencies (`typescript`, `vitest`, `tsx`, `@types/node`), and scripts (`typecheck`, `build`, `test`, `cli`) in `package.json`
- [X] T002 [P] Configure strict TypeScript compiler settings (`strict: true`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `outDir: "dist"`) in `tsconfig.json`
- [X] T003 [P] Configure Vitest test runner for `tests/**/*.test.ts` in `vitest.config.ts`
- [X] T004 [P] Create layered directory scaffold (`src/domain/`, `src/lib/`, `src/store/`, `src/services/`, `src/cli/`, `tests/unit/`, `tests/scenarios/fixtures/`, `tests/performance/`) per `specs/001-draft-invoice/plan.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Build core domain types, transport-agnostic errors, exact BigInt money math, ISO calendar date utilities, and the swappable in-memory store.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 [P] Define JSON-serializable domain types and DTOs in `src/domain/types.ts` citing canonical field constraints from `specs/001-draft-invoice/data-model.md`: `WorkspaceData.client`, `WorkspaceData.clients`, `WorkspaceMeta.today`, `WorkspaceMeta.currency`, `AccountingPeriod.period`, `AccountingPeriod.start`, `AccountingPeriod.end`, `AccountingPeriod.status`, `Account.number`, `Account.name`, `Account.type`, `TaxConfig.rate_pct`, `TaxConfig.applies_to`, `Client.id`, `Client.name`, `Client.retainer_balance`, `Client.retainer_auto_apply`, `Employee.id`, `Employee.name`, `Employee.bill_rate`, `HourlyProject.id`, `HourlyProject.client_id`, `HourlyProject.contract_type`, `HourlyProject.bill_max`, `HourlyProject.labor_billed_to_date`, `FixedFeeProject.id`, `FixedFeeProject.client_id`, `FixedFeeProject.contract_type`, `FixedFeeProject.fee`, `FixedFeeProject.percent_complete_billed`, `FixedFeeProject.billed_to_date`, `FixedFeeProject.percent_complete_current`, `TimeEntry.id`, `TimeEntry.date`, `TimeEntry.project_id`, `TimeEntry.employee_id`, `TimeEntry.hours`, `TimeEntry.status`, `TimeEntry.write_down_pct`, `TimeEntry.invoice_id`, `Expense.id`, `Expense.date`, `Expense.project_id`, `Expense.category`, `Expense.cost`, `Expense.markup_pct`, `Expense.write_down_pct`, `Expense.status`, `Expense.invoice_id`, `BillingPeriod.start_date`, `BillingPeriod.end_date`, `InvoiceLine.source_id`, `InvoiceLine.kind`, `InvoiceLine.description`, `InvoiceLine.quantity`, `InvoiceLine.rate`, `InvoiceLine.amount`, `InvoiceLine.taxable`, `Invoice.id`, `Invoice.client_id`, `Invoice.project_id`, `Invoice.invoice_date`, `Invoice.billing_period`, `Invoice.currency`, `Invoice.status`, `Invoice.lines`, `Invoice.subtotal`, `Invoice.tax`, `Invoice.total`, `Invoice.retainer_applied`, `Invoice.amount_due`, `Invoice.payments`, `DraftInvoiceSummary.id`, `DraftInvoiceSummary.project_id`, `DraftInvoiceSummary.client_id`, `DraftInvoiceSummary.invoice_date`, `DraftInvoiceSummary.billing_period`, `DraftInvoiceSummary.currency`, `DraftInvoiceSummary.subtotal`, `DraftInvoiceSummary.tax`, `DraftInvoiceSummary.total`, `DraftInvoiceSummary.retainer_applied`, `DraftInvoiceSummary.amount_due`, and `DraftInvoiceSummary.line_count`
- [X] T006 [P] Implement transport-agnostic `EngineErrorCode`, `EngineError`, `ServiceResult<T>`, `ok()`, and `err()` helpers per `specs/001-draft-invoice/contracts/draft-invoice-service.contract.md` in `src/domain/errors.ts`
- [X] T007 [P] Implement zero-float BigInt exact decimal arithmetic, `Cents` integer helpers, symmetric half-away-from-zero `roundHalfUpToCents`, `amountToCents`, `centsToAmount`, and JSDoc documentation in `src/lib/money.ts`
- [X] T008 [P] Implement strict ISO `YYYY-MM-DD` calendar validation (`isValidIsoDate`, `validateDateRange`, `isDateInRange`) enforcing `BillingPeriod.start_date` and `BillingPeriod.end_date` from `specs/001-draft-invoice/data-model.md` in `src/lib/dates.ts`
- [X] T009 Define narrow, platform-swappable `InvoicingStore` interface (read workspace metadata/tax/clients/projects/employees/entries, query/save/replace drafts, allocate sequential `INV-` IDs) in `src/store/invoicing-store.ts` (depends on T005)
- [X] T010 Implement `InMemoryInvoicingStore` with defensive deep cloning, sequential `INV-<N>` allocation, per-project open-draft replacement, and workspace load validation enforcing `WorkspaceData.client`, `WorkspaceData.clients`, `WorkspaceMeta.today`, `WorkspaceMeta.currency`, `TaxConfig.rate_pct`, `TaxConfig.applies_to`, `Client.retainer_balance`, `Client.retainer_auto_apply`, `Employee.bill_rate`, `TimeEntry.hours`, `TimeEntry.write_down_pct`, `Expense.cost`, `Expense.markup_pct`, `Expense.write_down_pct`, `HourlyProject.labor_billed_to_date`, `FixedFeeProject.fee`, `FixedFeeProject.percent_complete_billed`, and `FixedFeeProject.percent_complete_current` from `specs/001-draft-invoice/data-model.md` in `src/store/in-memory-store.ts` (depends on T005, T006, T008, T009)
- [X] T011 [P] Write unit tests for every public helper in `src/lib/money.ts` (repeating decimals `0.333333 * 150 = 50.00`, `55 * 8.25% = 4.54`, `255.20 * 8.25% = 21.05`, negative half-up symmetry, cent conversion, invalid input handling) in `tests/unit/money.test.ts` (depends on T007)
- [X] T012 [P] Write unit tests for every public helper in `src/lib/dates.ts` (valid ISO dates, malformed dates, non-existent calendar dates like `2026-02-30`, `start_date > end_date`, inclusive range boundaries) in `tests/unit/dates.test.ts` (depends on T008)
- [X] T013 [P] Write unit tests for every public method in `src/store/in-memory-store.ts` and `src/domain/errors.ts` (`ok()`, `err()`, fixture single-`client` + multi-`clients` load, clone isolation, sequential `INV-1042` generation, single open draft per project replacement, filtering `draft` vs `posted`/`voided`) in `tests/unit/in-memory-store.test.ts` (depends on T006, T010)

**Checkpoint**: Foundation ready — `money`, `dates`, `domain`, and `InMemoryInvoicingStore` compile cleanly and pass unit tests; user story implementation can begin.

---

## Phase 3: User Story 1 - Draft an Hourly Project Invoice with Time, Expenses, Write-Downs, and Tax (Priority: P1) 🎯 MVP

**Goal**: Generate cent-exact draft invoices for hourly projects covering an inclusive date range with unbilled time entries (fractional hours + write-downs), unbilled expenses (markup → write-down → tax), printed subtotal/tax/total reconciliation, open-draft replacement, and strict non-mutation of source records.

**Independent Test**: Request a draft invoice for an hourly project (`PRJ-A` or a cap-free hourly scenario) over `2026-04-01`–`2026-04-14` and verify every line amount, effective net rate, expense-only `8.25%` subtotal tax, `subtotal === sum(lines)`, `total === subtotal + tax`, `status === "draft"`, and untouched `unbilled` source entries.

### Tests for User Story 1

> **NOTE: Write these tests FIRST and verify they fail before implementing US1 services.**

- [X] T014 [P] [US1] Write unit tests for `priceLaborLine`, `priceExpenseLine`, `computeInvoiceTax`, and `verifyInvoiceReconciliation` (pecking order, `TE-0401..0408`, `EX-0401..0403`, net effective rate on written-down lines, 100% write-down, multi-expense taxable-subtotal tax rounding) in `tests/unit/line-pricing-service.test.ts`
- [X] T015 [P] [US1] Write unit tests for hourly `DraftInvoiceService.draftInvoice` (inclusive date range, deterministic date+id sort, excluding `billed` entries, non-mutation of `unbilled`/balances, `no_billable_items` empty result, open-draft replacement per project, and structured errors `PROJECT_NOT_FOUND`, `EMPLOYEE_NOT_FOUND`, `INVALID_DATE`, `INVALID_DATE_RANGE`) in `tests/unit/draft-invoice-service.test.ts`
- [X] T016 [P] [US1] Create multi-expense tax reconciliation scenario fixture (e.g., three `$10.00` expenses where subtotal tax `$2.48` differs from per-line sum `$2.49`) in `tests/scenarios/fixtures/multi-expense-tax.json`

### Implementation for User Story 1

- [X] T017 [US1] Implement `priceLaborLine`, `priceExpenseLine`, `computeInvoiceTax`, and `verifyInvoiceReconciliation` with JSDoc in `src/services/line-pricing-service.ts`, enforcing `TimeEntry.hours`, `TimeEntry.write_down_pct`, `Employee.bill_rate`, `Expense.cost`, `Expense.markup_pct`, `Expense.write_down_pct`, `Expense.category`, `TaxConfig.rate_pct`, `TaxConfig.applies_to`, `InvoiceLine.source_id`, `InvoiceLine.kind`, `InvoiceLine.description`, `InvoiceLine.quantity`, `InvoiceLine.rate`, `InvoiceLine.amount`, and `InvoiceLine.taxable` from `specs/001-draft-invoice/data-model.md` (depends on T005, T006, T007)
- [X] T018 [US1] Implement `DraftInvoiceService.draftInvoice` for hourly projects in `src/services/draft-invoice-service.ts` (date/entity validation, unbilled filtering, deterministic ordering, printed-line subtotal/tax/total assembly, `no_billable_items` leaving prior open drafts untouched, sequential ID + per-project draft replacement, and strict non-mutation keeping `TimeEntry.invoice_id` and `Expense.invoice_id` unset), enforcing `TimeEntry.invoice_id`, `Expense.invoice_id`, `Invoice.id`, `Invoice.client_id`, `Invoice.project_id`, `Invoice.invoice_date`, `Invoice.billing_period`, `Invoice.currency`, `Invoice.status`, `Invoice.lines`, `Invoice.subtotal`, `Invoice.tax`, `Invoice.total`, and `Invoice.payments` from `specs/001-draft-invoice/data-model.md` (depends on T009, T010, T017)
- [X] T019 [US1] Create embeddable `InvoicingEngine` facade (`fromJson`, `draftInvoice`) in `src/services/invoicing-engine.ts`, public library exports in `src/index.ts`, and MVP facade unit tests for `fromJson` and `draftInvoice` in `tests/unit/invoicing-engine.test.ts` (depends on T010, T018)

**Checkpoint**: User Story 1 (MVP) is independently functional and passes all hourly pricing, tax, reconciliation, validation, and non-mutation tests.

---

## Phase 4: User Story 2 - Enforce Labor Bill Max (Not-to-Exceed) via Overage Adjustment (Priority: P2)

**Goal**: Keep all full labor lines visible on capped hourly projects while appending a single negative, non-taxable Billing Adjustments overage line so net labor respects `bill_max` and expenses remain outside the cap.

**Independent Test**: Draft `PRJ-A` (`$10,000.00` labor Bill Max, `$9,400.00` billed to date, `$1,212.50` April labor, `$255.20` expenses) and verify all 8 labor lines appear, a `-$612.50` non-taxable `overage_adjustment` line is appended, net labor equals `$600.00`, expenses bill uncapped at `$255.20`, `subtotal = $855.20`, `tax = $21.05`, and `total = $876.25`.

### Tests for User Story 2

- [X] T020 [P] [US2] Add unit tests for `computeBillMaxOverage` (within cap, partial headroom `$600` vs `$1,212.50` → `-$612.50`, zero/exceeded headroom offsetting 100% of labor, no `bill_max`, expenses unaffected) in `tests/unit/line-pricing-service.test.ts`
- [X] T021 [P] [US2] Create exhausted Bill Max scenario fixture (labor cap already reached with new unbilled labor and uncapped expenses) in `tests/scenarios/fixtures/bill-max-exhausted.json`

### Implementation for User Story 2

- [X] T022 [US2] Implement `computeBillMaxOverage` with JSDoc in `src/services/line-pricing-service.ts`, enforcing `HourlyProject.bill_max`, `HourlyProject.labor_billed_to_date`, `InvoiceLine.source_id` (`null`), `InvoiceLine.kind` (`"overage_adjustment"`), `InvoiceLine.description`, `InvoiceLine.quantity` (`1`), `InvoiceLine.rate`, `InvoiceLine.amount`, and `InvoiceLine.taxable` (`false`) from `specs/001-draft-invoice/data-model.md` (depends on T017)
- [X] T023 [US2] Integrate `computeBillMaxOverage` into hourly draft assembly in `src/services/draft-invoice-service.ts` and add Bill Max integration tests in `tests/unit/draft-invoice-service.test.ts` (depends on T018, T022)

**Checkpoint**: User Stories 1 AND 2 pass independently; `PRJ-A` lines, overage adjustment, subtotal, tax, and total reconcile exactly.

---

## Phase 5: User Story 3 - Draft a Fixed-Fee Percent-Complete Invoice Including Over-Billing Credit (Priority: P3)

**Goal**: Support fixed-fee percent-complete drafting for both positive progress charges and downward revision credits (`PRJ-B` `60% → 55%` = `-$2,500.00`), plus any unbilled reimbursable expenses on the project.

**Independent Test**: Draft `PRJ-B` (`$50,000.00` fee, `60%` / `$30,000.00` billed, `55%` current) and verify a single non-taxable `fixed_fee` credit line of `-$2,500.00`, `subtotal = -$2,500.00`, `tax = $0.00`, `total = -$2,500.00`; also test positive `60% → 75%` (`+$7,500.00`) and unchanged `60% → 60%` (`no_billable_items`).

### Tests for User Story 3

- [X] T024 [P] [US3] Add unit tests for `priceFixedFeeProgress` (downward revision credit `-$2,500.00`, positive progress `+$7,500.00`, unchanged `$0.00`, invalid percentage bounds) in `tests/unit/line-pricing-service.test.ts`
- [X] T025 [P] [US3] Create fixed-fee variants scenario fixture (positive progress, unchanged empty draft, and fixed-fee project with unbilled taxable expenses) in `tests/scenarios/fixtures/fixed-fee-variants.json`

### Implementation for User Story 3

- [X] T026 [US3] Implement `priceFixedFeeProgress` with JSDoc in `src/services/line-pricing-service.ts`, enforcing `FixedFeeProject.fee`, `FixedFeeProject.percent_complete_billed`, `FixedFeeProject.billed_to_date`, `FixedFeeProject.percent_complete_current`, `InvoiceLine.source_id`, `InvoiceLine.kind` (`"fixed_fee"`), `InvoiceLine.quantity` (`1`), `InvoiceLine.rate`, `InvoiceLine.amount`, and `InvoiceLine.taxable` (`false`) from `specs/001-draft-invoice/data-model.md` (depends on T017)
- [X] T027 [US3] Add fixed-fee branch (progress/credit line + any unbilled expenses in `[start_date, end_date]` + `no_billable_items` when delta is `$0.00` and no expenses exist) in `src/services/draft-invoice-service.ts` and add fixed-fee draft tests in `tests/unit/draft-invoice-service.test.ts` (depends on T018, T026)

**Checkpoint**: User Stories 1, 2, AND 3 all pass independently across both contract types (`hourly` and `fixed_fee`).

---

## Phase 6: User Story 4 - Automatically Apply Client Retainer to Draft Invoices (Priority: P4)

**Goal**: Automatically apply client retainer post-tax to positive draft totals strictly governed by `client.retainer_auto_apply`, capping at `min(retainer_balance, total)` and applying `$0.00` when disabled, zero balance, or non-positive/credit total.

**Independent Test**: Verify four states: `PRJ-A` (`$876.25` total, `$500.00` balance, auto-apply `true` → `retainer_applied = $500.00`, `amount_due = $376.25`), balance > total (`$1,000.00` vs `$450.00` → `$450.00` applied, `$0.00` due), auto-apply `false` (`$0.00` applied), and `PRJ-B` credit (`-$2,500.00` → `$0.00` applied, `amount_due = -$2,500.00`).

### Tests for User Story 4

- [X] T028 [P] [US4] Add unit tests for `computeRetainerApplied` (partial apply `$500` on `$876.25`, full cover `$1,000` on `$450`, `retainer_auto_apply = false`/omitted, zero balance, and negative/zero credit total) in `tests/unit/line-pricing-service.test.ts`
- [X] T029 [P] [US4] Create retainer variants scenario fixture covering all four retainer auto-apply states in `tests/scenarios/fixtures/retainer-variants.json`

### Implementation for User Story 4

- [X] T030 [US4] Implement `computeRetainerApplied` with JSDoc in `src/services/line-pricing-service.ts`, strictly enforcing `Client.retainer_auto_apply`, `Client.retainer_balance`, `Invoice.total`, `Invoice.retainer_applied`, and `Invoice.amount_due` from `specs/001-draft-invoice/data-model.md` (depends on T017)
- [X] T031 [US4] Wire `computeRetainerApplied` and post-retainer `verifyInvoiceReconciliation` into `DraftInvoiceService` in `src/services/draft-invoice-service.ts` and add retainer draft tests in `tests/unit/draft-invoice-service.test.ts` (depends on T023, T027, T030)

**Checkpoint**: User Stories 1–4 pass; `PRJ-A` (`amount_due = $376.25`) and `PRJ-B` (`amount_due = -$2,500.00`) produce exact fixture drafts.

---

## Phase 7: User Story 5 - List and Review Saved Draft Invoices Before Posting (Priority: P5)

**Goal**: Allow specialists to list saved `draft` invoices as compact summaries (with optional `project_id` filter) and review any individual draft by ID with full itemized lines, dynamically recalculated from live state on every read, plus expose all commands via the thin JSON console CLI.

**Independent Test**: Draft `PRJ-A` (`INV-1042`) and `PRJ-B` (`INV-1043`), call `listDrafts` to confirm both summaries appear (excluding posted `INV-1041`), mutate client retainer balance in memory and verify `listDrafts` and `getDraft("INV-1042")` immediately reflect the live retainer balance, verify `getDraft("INV-1041")` returns `INVOICE_NOT_DRAFT`, and validate the CLI `run` batch command JSON output.

### Tests for User Story 5

- [X] T032 [P] [US5] Add unit tests for `listDrafts` (summary shape, optional `project_id` filter, exclusion of `posted`/`voided`, deterministic ID ordering, empty list, dynamic live recalculation after retainer/entry mutations, draft becoming `line_count: 0` / `$0.00`) and `getDraft` (full lines recalculated live, `DRAFT_NOT_FOUND`, `INVOICE_NOT_DRAFT`) in `tests/unit/draft-invoice-service.test.ts`
- [X] T033 [P] [US5] Extend `tests/unit/invoicing-engine.test.ts` with unit tests for `InvoicingEngine.listDrafts`, `InvoicingEngine.getDraft`, and thin CLI JSON dispatch (`draft`, `list-drafts`, `get-draft`, `run`, error envelope & exit code)

### Implementation for User Story 5

- [X] T034 [US5] Extract shared pure `computeDraftInvoice` pipeline and implement `listDrafts` (enforcing `DraftInvoiceSummary.id`, `DraftInvoiceSummary.project_id`, `DraftInvoiceSummary.client_id`, `DraftInvoiceSummary.invoice_date`, `DraftInvoiceSummary.billing_period`, `DraftInvoiceSummary.currency`, `DraftInvoiceSummary.subtotal`, `DraftInvoiceSummary.tax`, `DraftInvoiceSummary.total`, `DraftInvoiceSummary.retainer_applied`, `DraftInvoiceSummary.amount_due`, and `DraftInvoiceSummary.line_count` from `specs/001-draft-invoice/data-model.md`) and `getDraft` with dynamic live recalculation on read in `src/services/draft-invoice-service.ts` (depends on T031)
- [X] T035 [US5] Expose `listDrafts` and `getDraft` on `InvoicingEngine` in `src/services/invoicing-engine.ts` and re-export all public service/domain symbols in `src/index.ts` (depends on T019, T034)
- [X] T036 [US5] Implement thin bash/console JSON-in/JSON-out CLI adapter (`draft`, `list-drafts`, `get-draft`, `run` batch session supporting `--fixture`, `--input`, and `stdin`) per `specs/001-draft-invoice/contracts/draft-invoice-service.contract.md` in `src/cli/index.ts` (depends on T035)

**Checkpoint**: All 5 user stories (`US1`–`US5`) are independently functional, library-embeddable, and operable via the JSON console CLI.

---

## Phase 8: Polish, Scenario Pool Verification & Performance Gate

**Purpose**: Prove financial accuracy across the full fixture & scenario pool, enforce the `< 200 ms` p99 latency gate, verify documentation quality, and run end-to-end quickstart checks.

- [X] T037 [P] Write golden fixture test suite for root `fixture.json` (`PRJ-A` & `PRJ-B` April 1–14 drafts, non-mutation, list/review flow) and all scenario fixtures (`multi-expense-tax.json`, `bill-max-exhausted.json`, `fixed-fee-variants.json`, `retainer-variants.json`) in `tests/scenarios/draft-scenarios.test.ts` (depends on T016, T021, T025, T029, T035)
- [X] T038 [P] Write automated p99 latency benchmark verifying `draftInvoice`, `listDrafts`, and `getDraft` complete in `< 200 ms` at `p99` over 200 iterations on `fixture.json` and on a 1,000-entry stress project in `tests/performance/draft-invoice.perf.test.ts` (depends on T035)
- [X] T039 Audit JSDoc comments and human readability across all public exports in `src/domain/`, `src/lib/`, `src/store/`, `src/services/`, and `src/cli/index.ts` per Constitution Principle III (depends on T036)
- [X] T040 Run `npm run typecheck`, `npm test`, and all `specs/001-draft-invoice/quickstart.md` console CLI commands; verify 0 type errors, 100% test pass rate, and `< 200 ms` p99 result (depends on T037, T038, T039)
- [X] T041 Record implementation and verification outcomes in `AI_LOG.md` (depends on T040)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — starts immediately.
- **Foundational (Phase 2)**: Depends on Phase 1 completion — **BLOCKS** all user stories (`US1`–`US5`).
- **User Story 1 (Phase 3 — P1 MVP)**: Depends on Phase 2; establishes `line-pricing-service.ts`, `draft-invoice-service.ts`, and `invoicing-engine.ts`.
- **User Stories 2, 3, 4 (Phases 4, 5, 6)**: Depend on Phase 3 core pricing/draft skeleton (`T017`/`T018`); their pricing helpers and scenario fixtures can be authored in parallel, then wired into `draft-invoice-service.ts` sequentially (`T023` → `T027` → `T031`).
- **User Story 5 (Phase 7)**: Depends on Phase 6 (`T031`) so live recalculation on `listDrafts` and `getDraft` exercises the complete pricing + Bill Max + fixed-fee + retainer pipeline.
- **Polish & Verification (Phase 8)**: Depends on Phase 7 (`T036`).

### Parallel Opportunities

- **Phase 1**: `T002`, `T003`, `T004` run in parallel after `T001`.
- **Phase 2**: `T005`, `T006`, `T007`, `T008` run in parallel; `T011`, `T012`, `T013` run in parallel once their targets finish.
- **Phase 3 (US1)**: `T014`, `T015`, `T016` run in parallel before `T017`–`T019`.
- **Phases 4–6 (US2–US4)**: Scenario fixtures (`T021`, `T025`, `T029`) and pricing unit tests (`T020`, `T024`, `T028`) can be prepared in parallel across stories.
- **Phase 7 (US5)**: `T032` and `T033` run in parallel before `T034`–`T036`.
- **Phase 8**: `T037` and `T038` run in parallel.

### Parallel Example: Foundational Phase (Phase 2)

```bash
# Author independent foundational modules in parallel:
Task T005: "Define domain types in src/domain/types.ts"
Task T006: "Implement ServiceResult and EngineError in src/domain/errors.ts"
Task T007: "Implement BigInt exact decimal money helpers in src/lib/money.ts"
Task T008: "Implement ISO date validation helpers in src/lib/dates.ts"
```

### Parallel Example: User Story 1 (Phase 3)

```bash
# Write US1 tests and scenario fixture in parallel before service implementation:
Task T014: "Unit tests for line pricing in tests/unit/line-pricing-service.test.ts"
Task T015: "Unit tests for hourly draftInvoice in tests/unit/draft-invoice-service.test.ts"
Task T016: "Multi-expense tax fixture in tests/scenarios/fixtures/multi-expense-tax.json"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete **Phase 1 (Setup)** and **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** — delivers exact hourly time & expense drafting, write-downs, subtotal tax, printed reconciliation, and non-mutation.
3. **STOP and VALIDATE**: Run unit tests for `money`, `dates`, `in-memory-store`, `line-pricing-service`, and `draft-invoice-service`.

### Incremental Delivery

1. Setup + Foundational → Core money/date/store foundation verified.
2. Add **US1** → Hourly T&E draft MVP verified.
3. Add **US2** → `PRJ-A` Labor Bill Max overage (`-$612.50`) verified.
4. Add **US3** → `PRJ-B` Fixed-fee credit (`-$2,500.00`) & positive progress verified.
5. Add **US4** → Client retainer auto-apply (`$500.00` on `PRJ-A`, `$0.00` on `PRJ-B`) verified.
6. Add **US5** → Saved draft summary listing, live-recalculated review lookup, and JSON console CLI verified.
7. Complete **Phase 8** → Full fixture/scenario pool, `< 200 ms` p99 benchmark, JSDoc audit, and quickstart validation pass.

---

## Notes

- Every task carries a sequential ID (`T001`–`T041`), exact file path, and `[US#]` label inside story phases.
- All constrained fields from `specs/001-draft-invoice/data-model.md` are explicitly cited in their implementing tasks (`T005`, `T008`, `T010`, `T017`, `T018`, `T022`, `T026`, `T030`, `T034`).
- Tests are written before or alongside each story increment to enforce Constitution Principle VI (all public methods unit-tested + scenario pool).

---

## Phase 9: Convergence

- [X] T042 Validate numeric bounds (`employee.bill_rate`, `entry.hours`, `entry.write_down_pct`, `expense.cost`, `expense.markup_pct`, `expense.write_down_pct`, `tax.rate_pct`, `project.bill_max.amount`, `project.labor_billed_to_date`, `client.retainer_balance`) inside `DraftInvoiceService.computeDraftInvoice` in `src/services/draft-invoice-service.ts` so invalid values from any custom `InvoicingStore` return structured `INVALID_INPUT` errors instead of throwing or producing invalid amounts, and add unit tests with a stub `InvoicingStore` in `tests/unit/draft-invoice-service.test.ts` per FR-011 (partial)
- [X] T043 Tighten `validateWorkspace` in `src/store/in-memory-store.ts` to validate enum fields (`TimeEntry.status`, `Expense.status`, `HourlyProject.bill_max.applies_to`, and `TaxConfig.applies_to` elements) and add unit tests in `tests/unit/in-memory-store.test.ts` per data-model.md (partial)
- [X] T044 Add explicit unit tests for `100%` expense write-down (`$0.00` line amount and `$0.00` tax) in `tests/unit/line-pricing-service.test.ts` and unbilled `start_date - 1`, exact `end_date`, and `end_date + 1` date-boundary filtering in `tests/unit/draft-invoice-service.test.ts` per SC-005 (partial)

---

## Phase 10: Convergence

- [X] T045 Mark every labor invoice line `taxable = false` in `priceLaborLine` and replace the unit test that expects labor to become taxable when `tax.applies_to` includes `"labor"` per FR-003 (contradicts)
- [X] T046 Add direct unit tests for public `roundPercentOfAmount` in `tests/unit/money.test.ts` per Constitution VI (partial)
