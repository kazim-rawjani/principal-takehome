---

description: "Actionable, dependency-ordered task list for Post an Invoice (002-post-invoice)"
---

# Tasks: Post an Invoice (`002-post-invoice`)

**Input**: Design documents from `/specs/002-post-invoice/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/post-invoice-service.contract.md`, `quickstart.md`

**Tests**: Required by Constitution Principle VI (unit tests for every public method + scenario pool), Constitution Principle IV (automated `p99 < 200 ms` latency benchmark), and `spec.md` FR-013 (comprehensive money/number alignment and reconciliation coverage across draft invoices, posted invoices, journals, expenses, tax, retainer balances, and fees).

**Organization**: Tasks are grouped by user story (`US1`–`US5`) so each story is independently implementable, testable, and verifiable as a clean increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps task to its user story (`[US1]`–`[US5]`); omitted in Setup, Foundational, and Polish phases
- All file paths are repository-relative (`src/`, `tests/`)

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Verify the existing `001-draft-invoice` codebase builds and passes all tests cleanly before adding Feature `002-post-invoice` modules.

- [X] T001 Verify clean `001-draft-invoice` baseline (`npm run typecheck && npm test`) and confirm target extension paths in `src/` and `tests/` per `specs/002-post-invoice/plan.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Extend shared domain types, error codes, storage interface, in-memory store (periods, chart of accounts, journal ledger, atomic commit), and shared live-draft computation pipeline so all posting user stories can build on a single consistent core.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 [P] Extend `EngineErrorCode` with `INVOICE_NOT_FOUND`, `ACCOUNTING_PERIOD_CLOSED`, `ACCOUNTING_PERIOD_NOT_FOUND`, `ACCOUNT_NOT_FOUND`, `EMPTY_DRAFT`, and `JOURNAL_ENTRY_CONFLICT` per `specs/002-post-invoice/contracts/post-invoice-service.contract.md` in `src/domain/errors.ts`
- [X] T003 [P] Add JSON-serializable posting and ledger types (`JournalLine`, `JournalEntry`, `PostInvoiceRequest`, `PostInvoiceResponse`, `GetInvoiceRequest`, `GetInvoiceResponse`, `ListJournalEntriesRequest`, `ListJournalEntriesResponse`, `PostInvoiceCommitPayload`, updated `WorkspaceData`, and `CliBatchCommand` variants `post`, `get-invoice`, `list-journals`) in `src/domain/types.ts`, citing canonical field constraints from `specs/002-post-invoice/data-model.md`: `JournalLine.account`, `JournalLine.debit`, `JournalLine.credit`, `JournalEntry.id`, `JournalEntry.date`, `JournalEntry.source`, `JournalEntry.memo`, `JournalEntry.lines`, `WorkspaceData.journal_entries`, `WorkspaceData.accounting_periods`, `WorkspaceData.chart_of_accounts`, `PostInvoiceRequest.invoice_id`, `PostInvoiceRequest.posting_date`, `PostInvoiceResponse.invoice`, `PostInvoiceResponse.journal_entries`, `GetInvoiceRequest.invoice_id`, `GetInvoiceResponse.invoice`, `ListJournalEntriesRequest.source`, `ListJournalEntriesResponse.journal_entries`, `PostInvoiceCommitPayload.postedInvoice`, `PostInvoiceCommitPayload.journalEntries`, `PostInvoiceCommitPayload.billedTimeEntryIds`, `PostInvoiceCommitPayload.billedExpenseIds`, `PostInvoiceCommitPayload.clientId`, `PostInvoiceCommitPayload.newClientRetainerBalance`, `PostInvoiceCommitPayload.hourlyProjectUpdate`, and `PostInvoiceCommitPayload.fixedFeeProjectUpdate`
- [X] T004 Extend `InvoicingStore` interface with `getAccountingPeriods()`, `findAccountingPeriodForDate(date)`, `getChartOfAccounts()`, `getAccountByNumber(accountNumber)`, `listJournalEntries(source?)`, `hasJournalEntryId(journalEntryId)`, and atomic `commitPostedInvoice(commit: PostInvoiceCommitPayload)` in `src/store/invoicing-store.ts` (depends on T003)
- [X] T005 Implement backward-compatible validation and storage for `WorkspaceData.accounting_periods` (unique periods, valid ISO `start <= end`, non-overlapping ranges, `"open" | "closed"`), `WorkspaceData.chart_of_accounts` (unique account numbers, valid `AccountType`), and `WorkspaceData.journal_entries` (unique IDs, valid ISO dates, valid non-zero `JournalLine.debit`/`JournalLine.credit` lines balanced to exact cents, and validating every seeded `JournalLine.account` against `WorkspaceData.chart_of_accounts` whenever `chart_of_accounts` is provided), plus `findAccountingPeriodForDate`, `getAccountByNumber`, `listJournalEntries`, `hasJournalEntryId`, atomic `commitPostedInvoice` enforcing `PostInvoiceCommitPayload.postedInvoice`, `PostInvoiceCommitPayload.journalEntries`, `PostInvoiceCommitPayload.billedTimeEntryIds`, `PostInvoiceCommitPayload.billedExpenseIds`, `PostInvoiceCommitPayload.clientId`, `PostInvoiceCommitPayload.newClientRetainerBalance`, `PostInvoiceCommitPayload.hourlyProjectUpdate`, and `PostInvoiceCommitPayload.fixedFeeProjectUpdate` from `specs/002-post-invoice/data-model.md`, and include `journal_entries` in `getStateSnapshot()` in `src/store/in-memory-store.ts` (depends on T002, T003, T004)
- [X] T006 Expose a public `computeLiveDraftInvoice(projectId, billingPeriod, invoiceDate, invoiceId)` method on `DraftInvoiceService` (sharing the single pure live-calculation pipeline used by `draftInvoice`, `listDrafts`, and `getDraft`) in `src/services/draft-invoice-service.ts` (depends on T003)
- [X] T007 [P] Add unit tests covering `InMemoryInvoicingStore` loading/validation of `accounting_periods` (including overlap rejection), `chart_of_accounts`, `journal_entries` (including unbalanced, duplicate-ID, and unknown-account rejection when `chart_of_accounts` is present), optional-omission backward compatibility with `001` fixtures, lookup methods, and atomic `commitPostedInvoice` mutations + defensive cloning in `tests/unit/in-memory-store.test.ts` (depends on T005)

**Checkpoint**: Foundation ready — extended types, error codes, store persistence/validation, atomic commit seam, and shared live-draft computation compile cleanly and pass all existing `001` + new store unit tests.

---

## Phase 3: User Story 1 - Post an Hourly Draft Invoice with Balanced Revenue, Adjustment, Tax, and Retainer Journals (Priority: P1) 🎯 MVP

**Goal**: Post a saved hourly `draft` invoice into an open accounting period, transitioning its status to `posted`, generating balanced `JE-<suffix>-1` (Accounts Receivable `1200`, Bill Max Billing Adjustments `4900`, Fee Revenue - Labor `4000`, Reimbursable Expense Revenue `4100`, Sales Tax Payable `2100`) and optional `JE-<suffix>-2` (`2200` / `1200` retainer application), marking source time entries and expenses `billed` with `invoice_id`, updating `labor_billed_to_date` + `billed_history`, and reducing `client.retainer_balance`.

**Independent Test**: Draft `PRJ-A` for `2026-04-01` through `2026-04-14`, post `INV-1042` on `2026-04-14`, and verify `status === "posted"`, identical totals (`$855.20` subtotal, `$21.05` tax, `$876.25` total, `$500.00` retainer applied, `$376.25` amount due), balanced `JE-1042-1` (`$1,488.75`) and `JE-1042-2` (`$500.00`), all 8 time entries + 3 expenses marked `billed` with `INV-1042`, `PRJ-A.labor_billed_to_date === $10,000.00`, and `CL-100.retainer_balance === $0.00`.

### Tests for User Story 1

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US1 services.**

- [X] T008 [P] [US1] Write unit tests for hourly journal construction (`buildPostingJournalEntries`, `verifyJournalEntryBalanced`, `deriveJournalEntryPrefix`) covering standard hourly invoice with Bill Max overage + tax + retainer (`PRJ-A` `INV-1042`), hourly without overage or retainer (single `JE-*-1`), net printed write-down amounts to `4000`/`4100`, full retainer coverage (`amount_due = $0.00`), and non-zero line/balance invariants in `tests/unit/journal-builder-service.test.ts`
- [X] T009 [P] [US1] Write unit tests for hourly `PostInvoiceService.postInvoice` covering draft→posted status update, frozen invoice totals matching draft, `JE-*-1`/`JE-*-2` creation, time entry & expense `billed` + `invoice_id` linkage, `labor_billed_to_date` + `billed_history` update (net of Bill Max overage), `retainer_balance` deduction, removal from `listDrafts`, and `retainer_auto_apply = false` (no `JE-*-2`) in `tests/unit/post-invoice-service.test.ts`

### Implementation for User Story 1

- [X] T010 [US1] Implement pure integer-cent journal builder (`deriveJournalEntryPrefix`, `buildPostingJournalEntries`, `verifyJournalEntryBalanced`) with JSDoc in `src/services/journal-builder-service.ts`, enforcing `JournalLine.account`, `JournalLine.debit`, `JournalLine.credit`, `JournalEntry.id`, `JournalEntry.date`, `JournalEntry.source`, `JournalEntry.memo`, and `JournalEntry.lines` from `specs/002-post-invoice/data-model.md` for positive hourly invoices (`1200`, `4900`, `4000`, `4100`, `2100`, `2200`) and omitting zero-dollar lines/entries (depends on T003)
- [X] T011 [US1] Implement `PostInvoiceService.postInvoice` core workflow for hourly drafts in `src/services/post-invoice-service.ts` (validate `PostInvoiceRequest.invoice_id` and `PostInvoiceRequest.posting_date` from `specs/002-post-invoice/data-model.md`, verify `draft` status, verify open period, invoke `DraftInvoiceService.computeLiveDraftInvoice`, build & verify balanced journal entries against `chart_of_accounts`, commit atomically via `store.commitPostedInvoice`, and return `PostInvoiceResponse.invoice` and `PostInvoiceResponse.journal_entries` per `specs/002-post-invoice/data-model.md`) (depends on T005, T006, T010)
- [X] T012 [US1] Compose `PostInvoiceService` into `InvoicingEngine` (`postInvoice`) in `src/services/invoicing-engine.ts`, re-export posting services/helpers/types in `src/index.ts`, and add golden `PRJ-A` (`INV-1042`) draft-and-post money alignment test against root `fixture.json` in `tests/scenarios/post-scenarios.test.ts` (depends on T011)

**Checkpoint**: User Story 1 (MVP) is independently functional and passes all hourly posting, double-entry balance, sub-ledger linkage, and `PRJ-A` fixture tests.

---

## Phase 4: User Story 2 - Post a Fixed-Fee Draft Invoice Including Downward Percent-Complete Credit (Priority: P2)

**Goal**: Post fixed-fee percent-complete drafts — both positive incremental progress (`Dr 1200 / Cr 4000` + optional retainer `JE-2`) and downward percent-complete credits (`PRJ-B` `-$2,500.00`: `Dr 4000 / Cr 2300` Unapplied Client Credits), including mixed fixed-fee credit + taxable expense invoices (both negative and positive net totals) — while updating `percent_complete_billed` and `billed_to_date`.

**Independent Test**: Draft and post `PRJ-B` (`60% → 55%`, `-$2,500.00` credit) on `2026-04-14` and verify `status === "posted"`, single balanced `JE-1043-1` (`Dr 4000 $2,500.00` / `Cr 2300 $2,500.00`), no `JE-1043-2`, `PRJ-B.percent_complete_billed === 55`, `PRJ-B.billed_to_date === $27,500.00`, and untouched retainer balance; plus test positive fixed-fee progress (`60% → 75%`) and mixed credit + taxable expense invoices.

### Tests for User Story 2

- [X] T013 [P] [US2] Add unit tests in `tests/unit/journal-builder-service.test.ts` for fixed-fee journal generation: downward credit (`PRJ-B` `-$2,500.00` → `Dr 4000 / Cr 2300`), positive progress (`+$7,500.00` with retainer → `JE-1` `Dr 1200 / Cr 4000` + `JE-2` `Dr 2200 / Cr 1200`), mixed negative net (`-$2,500` fee + `$200` expense + `$16.50` tax = `-$2,283.50` → `Dr 4000 $2,500` / `Cr 4100 $200, Cr 2100 $16.50, Cr 2300 $2,283.50`), and mixed positive net (`-$100` fee + `$200` expense + `$16.50` tax = `+$116.50` → `Dr 1200 $116.50, Dr 4000 $100` / `Cr 4100 $200, Cr 2100 $16.50`)
- [X] T014 [P] [US2] Create mixed fixed-fee scenario fixture (positive progress + retainer, downward credit + expenses yielding negative total, downward credit + expenses yielding positive total) in `tests/scenarios/fixtures/post-mixed-fixed-fee.json`
- [X] T015 [P] [US2] Add unit tests in `tests/unit/post-invoice-service.test.ts` for fixed-fee posting verifying `percent_complete_billed` and `billed_to_date` updates, expense `billed` linkage on fixed-fee invoices, retainer application only when `total > 0`, and untouched retainer on credit invoices

### Implementation for User Story 2

- [X] T016 [US2] Extend `buildPostingJournalEntries` in `src/services/journal-builder-service.ts` to handle negative `4000` (`fixed_fee` credit) debits, negative `total` crediting `2300` (`Unapplied Client Credits`), and mixed-sign fixed-fee + expense + tax combinations while preserving exact balance and zero-line omission (depends on T010)
- [X] T017 [US2] Extend `PostInvoiceService.postInvoice` in `src/services/post-invoice-service.ts` to compute `PostInvoiceCommitPayload.fixedFeeProjectUpdate` (`newPercentCompleteBilled`, `newBilledToDate`) per `specs/002-post-invoice/data-model.md` whenever a `fixed_fee` line is posted, mark any fixed-fee invoice expenses `billed`, and verify `PRJ-B` (`INV-1043`) plus `post-mixed-fixed-fee.json` scenarios in `tests/scenarios/post-scenarios.test.ts` (depends on T011, T014, T016)

**Checkpoint**: User Stories 1 and 2 both pass independently — both hourly (`PRJ-A`) and fixed-fee (`PRJ-B` and mixed) invoices post with exact double-entry balance and project/client updates.

---

## Phase 5: User Story 3 - Enforce Open Accounting Period and Posting Eligibility Guards (Priority: P3)

**Goal**: Atomically reject every invalid posting attempt — closed accounting periods (such as March `2026-03` including boundary dates `2026-03-01` and `2026-03-31`), unconfigured periods (`2026-05-01`), malformed `posting_date`, non-existent invoice IDs, already `posted` (`INV-1041` or re-posted `INV-1042`) or `voided` invoices, drafts that recalculate to `0` lines (`EMPTY_DRAFT`), missing required chart-of-accounts numbers (`ACCOUNT_NOT_FOUND`), and duplicate journal entry IDs (`JOURNAL_ENTRY_CONFLICT`) — with zero partial mutations.

**Independent Test**: Attempt each invalid posting case and assert the exact structured `EngineErrorCode` is returned while the full `InMemoryInvoicingStore.getStateSnapshot()` before and after the failed call is deep-equal.

### Tests for User Story 3

- [X] T018 [P] [US3] Create edge-case fixture covering closed/open period boundary dates, missing chart-of-accounts entry (`4900` omitted for capped project), exhausted Bill Max (`$0.00` net), 100% write-down (`$0.00` lines), and pre-existing `JE-` ID collision in `tests/scenarios/fixtures/post-zero-and-edge-cases.json`
- [X] T019 [P] [US3] Add comprehensive guard, boundary, and atomicity unit tests in `tests/unit/post-invoice-service.test.ts` asserting exact error codes (`ACCOUNTING_PERIOD_CLOSED` on March start `2026-03-01` / mid / end `2026-03-31`, `ACCOUNTING_PERIOD_NOT_FOUND`, `INVALID_DATE`, `INVALID_INPUT`, `INVOICE_NOT_FOUND`, `INVOICE_NOT_DRAFT` on `INV-1041` and duplicate post, `EMPTY_DRAFT`, `ACCOUNT_NOT_FOUND`, `JOURNAL_ENTRY_CONFLICT`), proving bit-for-bit identical `getStateSnapshot()` before and after every failure, and asserting positive open-period boundary `posting_date` overrides (`2026-04-01` and `2026-04-30`) update both `invoice.invoice_date` and every generated `je.date`

### Implementation for User Story 3

- [X] T020 [US3] Harden pre-commit validation and guard ordering in `src/services/post-invoice-service.ts` (strict ISO `posting_date` check, open-period boundary check, live non-empty draft check returning `EMPTY_DRAFT`, required COA membership check returning `ACCOUNT_NOT_FOUND`, journal ID uniqueness check returning `JOURNAL_ENTRY_CONFLICT`, and pre-commit verification that every referenced source entry is still `"unbilled"`) so zero mutations can occur on any failure path, and add closed-period / missing-account / duplicate-post scenario tests in `tests/scenarios/post-scenarios.test.ts` (depends on T011, T018, T019)

**Checkpoint**: All financial control guards (especially binding fixture rule #3: nothing posted into a closed accounting period) pass with proven atomic rollback.

---

## Phase 6: User Story 4 - Preserve Cross-Ledger Reconciliation Across Multi-Invoice and Shared-Retainer Posting (Priority: P4)

**Goal**: Prove exact penny-level numerical alignment and reconciliation across draft invoices, posted invoices, journal entries, expenses, sales tax, client retainer balances (including sequential multi-project posting sharing one retainer), fees, Bill Max overages, zero-total invoices (exhausted Bill Max & 100% write-down), and full workspace trial balances.

**Independent Test**: (1) Draft two positive invoices (`$300.00` and `$400.00`) sharing a `$500.00` retainer, post sequentially, and verify `$300.00` then `$200.00` retainer consumption with `$0.00` ending balance and exact `2200`/`1200` reconciliation; (2) draft & post `PRJ-A` and `PRJ-B` from `fixture.json` in both orders (`PRJ-A`→`PRJ-B` and `PRJ-B`→`PRJ-A`), re-drafting `PRJ-A` afterward yields `no_billable_items`, and every single cross-ledger reconciliation invariant and full 5-entry workspace trial balance (`$5,748.29`) holds to `$0.00`.

### Tests for User Story 4

- [X] T021 [P] [US4] Create shared-retainer sequential multi-project posting scenario fixture (two positive drafts `$300.00` and `$400.00` for one client with `$500.00` `retainer_auto_apply: true`, plus a third project verifying `0` remaining retainer) in `tests/scenarios/fixtures/post-shared-retainer.json`
- [X] T022 [P] [US4] Add unit tests for `verifyTrialBalance` and `verifyPostedInvoiceReconciliation` plus zero-total journal cases (Bill Max exhausted `$300` labor / `-$300` overage → `Dr 4900 $300 / Cr 4000 $300` with no `1200`/`2300`/`JE-2`; 100% write-down `$0` lines → `0` journal entries) in `tests/unit/journal-builder-service.test.ts`

### Implementation for User Story 4

- [X] T023 [US4] Implement `verifyTrialBalance` and `verifyPostedInvoiceReconciliation` (enforcing all 7 cross-ledger exact-cent invariants from `specs/002-post-invoice/data-model.md` §4: entry balance, invoice math, `4000`/`4900` vs. project billed delta, `4100` vs. expenses, `2100` vs. tax, `2200` vs. retainer applied & client balance delta, and net `1200`/`2300` vs. `amount_due`) with JSDoc in `src/services/journal-builder-service.ts`, and verify zero-total invoices (exhausted Bill Max & 100% write-down) transition to `posted` cleanly in `src/services/post-invoice-service.ts` (depends on T016, T020, T022)
- [X] T024 [US4] Expand `tests/scenarios/post-scenarios.test.ts` with exhaustive money-alignment and reconciliation tests covering: (a) `fixture.json` `PRJ-A` + `PRJ-B` posted in both orders verifying identical final ledger/project/client balances and `$5,748.29` trial balance including `INV-1041`, (b) re-drafting `PRJ-A` after posting returns `no_billable_items`, (c) `post-shared-retainer.json` sequential live recalculation preventing negative retainer, (d) `post-zero-and-edge-cases.json` exhausted Bill Max (`$0` net) and 100% write-down (`0` JEs), and (e) invoking `verifyPostedInvoiceReconciliation` and `verifyTrialBalance` on every scenario (depends on T021, T023)

**Checkpoint**: Every financial dimension (drafts, posted invoices, journals, fees, overages, expenses, tax, retainer balances, unapplied credits, AR, trial balance) is proven reconciled to `$0.00` discrepancy.

---

## Phase 7: User Story 5 - Inspect Posted Invoices and Ledger Journal Entries for Audit Reconciliation (Priority: P5)

**Goal**: Provide read operations `getInvoice` and `listJournalEntries` (full ledger or filtered by `source`) on `PostInvoiceService` and `InvoicingEngine`, prove posted-invoice immutability against subsequent workspace changes, and expose `post`, `get-invoice`, and `list-journals` in the thin JSON CLI (`single` and batch `run`).

**Independent Test**: Post `INV-1042` and `INV-1043` in one CLI batch `run` session, call `get-invoice` on `INV-1042` and `INV-1043`, call `list-journals` filtered by `INV-1042` (2 entries) and unfiltered (5 entries including `JE-1041-1`/`JE-1041-2`), and confirm posted snapshots stay frozen even after later client/project changes.

### Tests for User Story 5

- [X] T025 [P] [US5] Add unit tests for `PostInvoiceService.getInvoice` (posted `INV-1041` & freshly posted `INV-1042` frozen immutability after later retainer/entry changes, `draft` lookup matching `getDraft` live recalculation after retainer change, `INVOICE_NOT_FOUND`, `INVALID_INPUT`) and `PostInvoiceService.listJournalEntries` (unfiltered deterministic ledger order, `source` filter matching `INV-1041`/`INV-1042`/`INV-1043`, unmatched source returning `[]`, `INVALID_INPUT`) in `tests/unit/post-invoice-service.test.ts`
- [X] T026 [P] [US5] Add facade and CLI JSON dispatch unit tests in `tests/unit/invoicing-engine.test.ts` covering `engine.postInvoice`, `engine.getInvoice`, `engine.listJournalEntries`, single CLI commands (`post`, `get-invoice`, `list-journals`), stateful batch `run` (`draft` → `draft` → `post` → `post` → `list-drafts` → `get-invoice` → `list-journals`), and non-zero exit codes on closed-period/error responses

### Implementation for User Story 5

- [X] T027 [US5] Implement `PostInvoiceService.getInvoice` (validating `GetInvoiceRequest.invoice_id`, returning the frozen snapshot for `posted`/`voided` invoices and delegating `draft` invoices to `DraftInvoiceService.computeLiveDraftInvoice` for `GetInvoiceResponse.invoice` per `specs/002-post-invoice/data-model.md`) and `PostInvoiceService.listJournalEntries` (validating `ListJournalEntriesRequest.source` and returning `ListJournalEntriesResponse.journal_entries` per `specs/002-post-invoice/data-model.md`) with JSDoc in `src/services/post-invoice-service.ts` (depends on T011, T025)
- [X] T028 [US5] Expose `getInvoice` and `listJournalEntries` on `InvoicingEngine` in `src/services/invoicing-engine.ts`, wire `post`, `get-invoice`, and `list-journals` into single-command and batch `run` dispatch (with `list-journals` defaulting empty input to `{}`) in `src/cli/index.ts`, and verify all exports in `src/index.ts` (depends on T026, T027)

**Checkpoint**: Full programmatic and console JSON CLI audit loop (`draft` → `list-drafts` → `get-draft` → `post` → `get-invoice` → `list-journals`) is complete and tested.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Verify Constitution Principle IV performance budget (`p99 < 200 ms`), documentation/JSDoc completeness, strict type checking, build output, and `quickstart.md` end-to-end CLI scenarios.

- [X] T029 [P] Write automated `p99 < 200 ms` latency benchmark for `postInvoice`, `getInvoice`, and `listJournalEntries` on root `fixture.json` and a 1,000-line synthetic hourly draft in `tests/performance/post-invoice.perf.test.ts` (depends on T028)
- [X] T030 Audit JSDoc comments on all new/updated public methods and helpers across `src/services/journal-builder-service.ts`, `src/services/post-invoice-service.ts`, `src/store/invoicing-store.ts`, `src/store/in-memory-store.ts`, `src/services/invoicing-engine.ts`, and `src/index.ts` per Constitution Principle III (depends on T028)
- [X] T031 Run full quality gate (`npm run typecheck`, `npm run build`, `npm test`) and execute the CLI validation commands documented in `specs/002-post-invoice/quickstart.md` to confirm 0 errors and exact expected JSON outputs (depends on T029, T030)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 — starts immediately.
- **Foundational (Phase 2)**: T002–T007 — depends on T001; **BLOCKS** all user stories (`US1`–`US5`).
- **User Story 1 (Phase 3, P1 🎯 MVP)**: T008–T012 — depends on Phase 2; delivers complete hourly invoice posting (`PRJ-A` / `INV-1042`).
- **User Story 2 (Phase 4, P2)**: T013–T017 — depends on Phase 2 + T010/T011; adds fixed-fee progress and downward revision credit posting (`PRJ-B` / `INV-1043` + mixed credit/expense).
- **User Story 3 (Phase 5, P3)**: T018–T020 — depends on Phase 2 + T011; hardens open-period, COA, duplicate-ID, and atomic failure guards.
- **User Story 4 (Phase 6, P4)**: T021–T024 — depends on US1–US3 (`T016`, `T020`); proves cross-ledger reconciliation across shared retainers, zero-total invoices, and multi-project trial balances.
- **User Story 5 (Phase 7, P5)**: T025–T028 — depends on Phase 2 + T011; adds `getInvoice`, `listJournalEntries`, and CLI commands (`post`, `get-invoice`, `list-journals`).
- **Polish (Phase 8)**: T029–T031 — depends on all user stories (`US1`–`US5`).

### Parallel Opportunities

- **Phase 2**: T002 (`src/domain/errors.ts`) and T003 (`src/domain/types.ts`) run in parallel; T006 (`draft-invoice-service.ts`) and T005 (`in-memory-store.ts`) can run in parallel once T004 finishes.
- **Phase 3 (US1)**: T008 (`journal-builder-service.test.ts`) and T009 (`post-invoice-service.test.ts`) run in parallel.
- **Phase 4 (US2)**: T013, T014 (`post-mixed-fixed-fee.json`), and T015 run in parallel.
- **Phase 5 (US3)**: T018 (`post-zero-and-edge-cases.json`) and T019 run in parallel.
- **Phase 6 (US4)**: T021 (`post-shared-retainer.json`) and T022 run in parallel.
- **Phase 7 (US5)**: T025 (`post-invoice-service.test.ts`) and T026 (`invoicing-engine.test.ts`) run in parallel.

### Parallel Example: User Story 2

```bash
# Write tests and scenario fixture for US2 in parallel before implementation:
Task T013: "Add fixed-fee journal builder unit tests in tests/unit/journal-builder-service.test.ts"
Task T014: "Create mixed fixed-fee scenario fixture in tests/scenarios/fixtures/post-mixed-fixed-fee.json"
Task T015: "Add fixed-fee posting unit tests in tests/unit/post-invoice-service.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (User Story 1: hourly posting with balanced `1200`/`4900`/`4000`/`4100`/`2100`/`2200` journals and atomic `PRJ-A` `INV-1042` state updates).
3. **STOP and VALIDATE**: Run `npm run typecheck && npm test` to confirm `PRJ-A` posts and reconciles cleanly with zero regressions to `001-draft-invoice`.

### Incremental Delivery

1. Setup + Foundational → core types, errors, store, and live-draft pipeline ready.
2. Add **US1 (P1)** → Hourly invoice posting (`PRJ-A` / `INV-1042`) works end-to-end.
3. Add **US2 (P2)** → Fixed-fee progress & credit posting (`PRJ-B` / `INV-1043` + `2300` Unapplied Client Credits + mixed expenses).
4. Add **US3 (P3)** → Closed accounting period (`2026-03`), COA, empty-draft, and atomic rollback guards hardened.
5. Add **US4 (P4)** → Shared-retainer sequential posting, zero-total invoices, and formal cross-ledger reconciliation suite complete.
6. Add **US5 (P5)** → `getInvoice`, `listJournalEntries`, and thin JSON CLI (`post`, `get-invoice`, `list-journals`, batch `run`).
7. Polish (Phase 8) → `p99 < 200 ms` performance proof, JSDoc audit, and `quickstart.md` CLI verification.

---

## Notes

- All tasks follow strict `- [ ] T### [P?] [Story?] Description with file path` format.
- Every constrained field defined in `specs/002-post-invoice/data-model.md` is explicitly cited by `Entity.field` in its implementing task(s).
- Existing `001-draft-invoice` tests and fixtures must continue passing with 0 regressions throughout all phases.

---

## Phase 9: Convergence

- [X] T032 Enforce exact 2-decimal-place (`$0.01`) precision validation on `JournalLine.debit` and `JournalLine.credit` inside `verifyJournalEntryBalanced` in `src/services/journal-builder-service.ts` (rejecting sub-cent amounts such as `100.004` rather than silently rounding) and add a unit test in `tests/unit/journal-builder-service.test.ts` per FR-007 (partial)
- [X] T033 Add unit tests in `tests/unit/post-invoice-service.test.ts` verifying atomic `INVOICE_NOT_DRAFT` rejection when posting a `voided` invoice (and frozen snapshot retrieval via `getInvoice`), plus atomic `ACCOUNTING_PERIOD_CLOSED` rejection when a draft's own `invoice_date` falls in closed period `2026-03` with `posting_date` omitted per US3/AC1, US3/AC3, SC-004 (partial)
- [X] T034 Update `runCli` JSDoc in `src/cli/index.ts` to document the `post`, `get-invoice`, and `list-journals` CLI commands alongside `draft`, `list-drafts`, `get-draft`, and `run` per Constitution III (partial)
