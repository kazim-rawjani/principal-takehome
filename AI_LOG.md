# AI_LOG — Ledgerline Invoicing Engine

Session activity for AI-assisted work and notable manual edits / user prompts.

---

## 2026-12-15 — Speckit bootstrap & constitution

### User prompt (summary)
- Build a small **Invoicing Engine** module using the **GitHub Speckit** full lifecycle.
- Ask clarifications; note assumptions; create modular functional specs; maintain a TODO list.
- Extract assumptions, design, specs, plan, testing, performance from that work.
- Constitution inputs:
  1. In-memory datastore only (no DB)
  2. Amounts round to 4 decimal places ($0.0001)
  3. TypeScript; simple, documented, in-memory
  4. p99 latency < 200 ms for engine calls
  5. Bash/console as sole UI
  6. Unit tests for all method calls
  7. JSON inputs and outputs

### AI actions
- Inspected `README.md`, `PROMPTS.md`, `fixture.json`.
- Installed Speckit project via `specify init --here --force --non-interactive --integration cursor-agent --script sh`.
- Authored `.specify/memory/constitution.md` v1.0.0 from the seven principles + fixture/PROMPTS cross-cutting constraints.
- Started clarification question set before `/speckit-specify` modular specs.
- Created this `AI_LOG.md`.

### Manual edits
- (none recorded this turn beyond user-owned `PROMPTS.md` / brief files already in repo)

### AI weaknesses / catches
- First `specify init --integration cursor` failed (ID is `cursor-agent`).
- Sandbox blocked creating `.cursor/`; re-ran init with full permissions.

### Follow-ups
- Await user answers to clarification questions.
- Then run `/speckit-specify` (modular features), `/speckit-clarify`, plan/tasks/analyze before implement.

---

## 2026-12-15 — Clarification Q1 (PRJ-B % complete)

### User prompt (summary)
- Today is 14 Apr; `%` complete is as of `percent_complete_set_by` (13 Apr).
- Fixture either missing 14 Apr progress, or invoice/journal must credit the amount previously billed above current %.

### AI actions
- Recorded A8 + Q1 answer in `PROMPTS.md`.
- Computed delta: (60 − 55)% × $50,000 = **$2,500** credit exposure.
- Asked user to choose engine behavior: credit entry (C1) vs treat as incomplete fixture (C2).

---

## 2026-12-15 — Q1 decision: credit on invoice (C1)

### User prompt (summary)
- Assume project entry is correct; issue a credit on the generated invoice so totals align with amount that should be billed; post journals accordingly.

### AI actions
- Locked **A9 / C1** in `PROMPTS.md`: negative fixed-fee progress when current% &lt; billed%; JE on post; roll billed markers to current after post.

---

## 2026-12-15 — Q2–Q10 closed; constitution v2.0.0; ASSUMPTIONS.md

### User prompt (summary)
- Q2 (c): full labor + adjustment line as **overages** (`4900`).
- Q3: accept write-down pecking order; explain how formula/order was derived.
- Q4: round to **2 dp**; amend constitution.
- Q5: retainer after tax on `amount_due`.
- Q6 (b): open-period void date; restore retainer; rollback labor billed-to-date.
- Q7/Q8: follow README + fixture; update PROMPTS.
- Q9: auto-close as assumption.
- Q10: README-first OK.
- Write assumptions in **`ASSUMPTIONS.md`**.

### AI actions
- Amended constitution **1.0.0 → 2.0.0** (Principle II: 4 dp → 2 dp half-up).
- Created `ASSUMPTIONS.md` (canonical A1–A22 + Q log).
- Updated `PROMPTS.md` (status, money 2 dp, Q7/Q8 README alignment, pointers).
- Documented write-down order rationale from INV-1041 / EX-0301 and tax rule.

### Notes
- Original user constitution asked for 4 dp; Q4 superseded that via MAJOR amend.

---

## 2026-12-15 — Document pecking order / write-down formulae in ASSUMPTIONS.md

### User prompt (summary)
- Document the pecking order and write-down formulae in `ASSUMPTIONS.md`.

### AI actions
- Expanded Money section: step table (base → markup → write-down → line → tax), formal `labor_amount` / `expense_amount` / `line_tax` formulae, invoice roll-up, fixture worked checks.

---

## 2026-12-16 — `/speckit-specify` Feature `001-draft-invoice`

### User prompt (summary)
- Run `/speckit-specify` for drafting an invoice for a project and date range (lines, subtotal, tax, retainer applied, amount due), producing drafts for `PRJ-A` and `PRJ-B` for April 1–14 from `fixture.json`.

### AI actions
- Resolved `spec-template` via `.specify/scripts/bash/resolve-template.sh`.
- Created `specs/001-draft-invoice/spec.md` with 4 prioritized user stories (hourly T&E + write-downs + tax, Bill Max overage adjustment, fixed-fee % complete + credit, retainer auto-apply), 13 functional requirements, edge cases, entities, measurable success criteria, and assumptions.
- Persisted active feature pointer in `.specify/feature.json`.
- Generated and validated `specs/001-draft-invoice/checklists/requirements.md` (16/16 passing, 0 `[NEEDS CLARIFICATION]`).
- Verified exact fixture math: `PRJ-A` (`$1,212.50` labor, `-$612.50` overage, `$255.20` expenses, `$855.20` subtotal, `$21.05` tax, `$876.25` total, `$500.00` retainer, `$376.25` due) and `PRJ-B` (`-$2,500.00` credit, `$0.00` tax/retainer, `-$2,500.00` due).

---

## 2026-12-16 — `/speckit-clarify` Feature `001-draft-invoice`

### User prompt (summary)
- Focus clarification on ensuring the invoice total equals the sum of the lines the client sees, plus tax, as printed.

### Clarifications resolved (3/3 accepted)
1. **Written-down line presentation (FR-003/FR-004)**: Option A — print net effective rate and net amount directly on the line (no separate client-visible write-down line).
2. **Multi-line tax rounding (FR-007)**: Option A — compute invoice tax once on the sum of printed (2 dp) taxable line amounts (`round2(taxable_subtotal × rate_pct / 100)`), synced to `ASSUMPTIONS.md`.
3. **Draft storage & re-drafting (FR-009)**: Option A — save draft with `status: "draft"` and sequential ID (`INV-1042`, etc.); re-drafting the same project replaces its open draft.

### AI actions
- Updated `specs/001-draft-invoice/spec.md` (`Clarifications`, `Edge Cases`, `FR-003`, `FR-004`, `FR-005`, `FR-007`, `FR-008`, `FR-009`, `Assumptions`) and synced tax rule in `ASSUMPTIONS.md`.
- Re-validated `specs/001-draft-invoice/checklists/requirements.md` (16/16 passing, 0 regressions).

---

## 2026-12-16 — `/speckit-clarify` (Pass 2: Draft Listing & Live Review)

### User prompt (summary)
- Add option for user to list saved draft invoices so the user can review and select which invoice to post later.

### Clarifications resolved (2/2 accepted)
1. **Listing detail & filtering**: Option B — summary list of saved `draft` invoices (`id`, `project_id`, `client_id`, `invoice_date`, `billing_period`, `currency`, `subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`, `line_count`, optional `project_id` filter) + single-draft review lookup by invoice ID for full itemized lines.
2. **Stale vs live recalculation on read**: Option C — dynamically recalculate lines, Bill Max overage, tax, retainer applied, and totals from live state on every list/review read while retaining invoice ID and billing period without mutating underlying state.

### AI actions
- Updated `specs/001-draft-invoice/spec.md` (`Clarifications`, `User Story 5`, `Edge Cases`, `FR-014`, `FR-015`).
- Re-validated `specs/001-draft-invoice/checklists/requirements.md` (16/16 passing, 0 regressions).

---

## 2026-12-16 — `/speckit-clarify` (Pass 3: `retainer_auto_apply` Scope)

### User prompt (summary)
- Ensure retainers are applied automatically when the client has `retainer_auto_apply = true`, referencing `fixture.json` for where `retainer_auto_apply` can be set.

### Clarifications resolved (1/1 accepted)
1. **Flag scope & overrides**: Option A — read `retainer_auto_apply` exclusively from `client` (`client.retainer_auto_apply` in `fixture.json`); no project-level or per-draft overrides; apply `min(client.retainer_balance, total)` when `true` and `total > 0`, else `$0.00`.

### AI actions
- Updated `specs/001-draft-invoice/spec.md` (`Clarifications`, `FR-008`, `Key Entities`).
- Re-validated `specs/001-draft-invoice/checklists/requirements.md` (16/16 passing, 0 regressions).

---

## 2026-12-16 — `/speckit-plan` Feature `001-draft-invoice`

### User prompt (summary)
- Design invoicing engine services so they can later be embedded in a host platform or exposed via a public API, while recording under Non-functional in `ASSUMPTIONS.md` that both the host platform and public API are out of scope now.

### AI actions
- Added Assumption **A23** under `## Non-functional` in `ASSUMPTIONS.md`.
- Ran `.specify/scripts/bash/setup-plan.sh --json` and verified local Node `v26.15.0` / npm `11.21.3`.
- Generated Phase 0 & Phase 1 design artifacts under `specs/001-draft-invoice/`:
  - `plan.md` (architecture, layered structure, Constitution Check — all 9 gates PASS)
  - `research.md` (6 technical decisions: BigInt exact decimal, embeddable services + `InvoicingStore` seam, live draft recalculation, ISO dates, TypeScript/Vitest toolchain, sequential IDs)
  - `data-model.md` (entities, validation rules, state transitions, invariants)
  - `contracts/draft-invoice-service.contract.md` (transport-agnostic `ServiceResult<T>`, `EngineErrorCode`, `draftInvoice`/`listDrafts`/`getDraft` JSON schemas, thin CLI contract)
  - `quickstart.md` (runnable validation scenarios and expected `PRJ-A` / `PRJ-B` outputs)

---

## 2026-12-16 — `/speckit-tasks` Feature `001-draft-invoice`

### User prompt (summary)
- Generate actionable, dependency-ordered `tasks.md` for `001-draft-invoice`.

### AI actions
- Ran `.specify/scripts/bash/setup-tasks.sh --json` to resolve the tasks template.
- Created `specs/001-draft-invoice/tasks.md` with **41 tasks (`T001`–`T041`)** across 8 phases (Setup, Foundational, US1–US5, Polish/Scenario/Perf Gate), citing every constrained `Entity.field` from `data-model.md`.

---

## 2026-12-16 — `/speckit-analyze` & Remediation (`001-draft-invoice`)

### User prompt (summary)
- Run `/speckit-analyze`, then fix all reported HIGH, MEDIUM, and LOW items before implementation.

### AI actions
- Ran read-only cross-artifact analysis across `spec.md`, `plan.md`, `data-model.md`, `contracts/draft-invoice-service.contract.md`, `tasks.md`, and `.specify/memory/constitution.md` (0 CRITICAL, 1 HIGH, 4 MEDIUM, 3 LOW; 100% requirement coverage).
- Resolved all 8 findings:
  - `E1` (HIGH): Added explicit `TimeEntry.invoice_id` and `Expense.invoice_id` citations in `tasks.md` (`T005`, `T018`).
  - `E2` (MEDIUM): Normalized all `DraftInvoiceSummary.<field>` citations in `tasks.md` (`T005`, `T034`).
  - `I1` (MEDIUM): Added `WorkspaceData` root schema (`client` + optional `clients[]`) in `data-model.md` and cited in `T005`/`T010`.
  - `I2` (MEDIUM): Clarified in `spec.md` (`FR-012`) and `contracts/` that `no_billable_items` leaves any pre-existing open draft untouched.
  - `I3` (MEDIUM): Added MVP unit tests for `InvoicingEngine` (`fromJson`, `draftInvoice`) into `T019` (Phase 3), keeping `listDrafts`/`getDraft`/CLI tests in `T033`.
  - `I4` (LOW): Corrected contract heading to `outcome: "drafted"`.
  - `C1` (LOW): Added explicit unit test coverage of `ok()`/`err()` helpers (`src/domain/errors.ts`) in `T013`.
  - `A1` (LOW): Synced fresh sequential ID on draft replacement (`FR-009`) and unrounded-base amount vs 2 dp effective rate wording (`FR-003`) in `spec.md`.

---

## 2026-12-16 — `/speckit-implement` Feature `001-draft-invoice`

### User prompt (summary)
- Execute `/speckit-implement` across all 41 tasks (`T001`–`T041`) for Feature `001-draft-invoice`.

### AI actions
- **Phase 1 (Setup)**: Created `.gitignore`, `package.json` (zero runtime dependencies; `typescript`, `vitest`, `tsx`, `@types/node`), `tsconfig.json` (`strict: true`, `NodeNext`), `vitest.config.ts`, and layered `src/` + `tests/` directories.
- **Phase 2 (Foundational)**: Implemented `src/domain/types.ts`, `src/domain/errors.ts`, `src/lib/money.ts` (exact BigInt base-10 decimal + symmetric half-away-from-zero `Cents`), `src/lib/dates.ts` (strict ISO `YYYY-MM-DD` validation), `src/store/invoicing-store.ts`, and `src/store/in-memory-store.ts` (defensive cloning, single/multi-client load validation, sequential `INV-<N>` allocation, single open draft per project replacement), plus full unit tests (`money.test.ts`, `dates.test.ts`, `in-memory-store.test.ts`).
- **Phases 3–7 (`US1`–`US5`)**:
  - Implemented pure pricing & reconciliation service in `src/services/line-pricing-service.ts` (`priceLaborLine`, `priceExpenseLine`, `computeBillMaxOverage`, `priceFixedFeeProgress`, `computeInvoiceTax`, `computeRetainerApplied`, `verifyInvoiceReconciliation`).
  - Implemented `DraftInvoiceService` in `src/services/draft-invoice-service.ts` with shared pure `computeDraftInvoice` pipeline, non-mutating drafting, per-project open-draft replacement, `no_billable_items` handling, and dynamic live recalculation on `listDrafts` and `getDraft`.
  - Implemented embeddable `InvoicingEngine` facade (`src/services/invoicing-engine.ts`), library entrypoint (`src/index.ts`), and thin JSON-in/JSON-out console CLI (`src/cli/index.ts` supporting `draft`, `list-drafts`, `get-draft`, and stateful batch `run`).
  - Authored scenario fixtures (`multi-expense-tax.json`, `bill-max-exhausted.json`, `fixed-fee-variants.json`, `retainer-variants.json`) and unit test suites (`line-pricing-service.test.ts`, `draft-invoice-service.test.ts`, `invoicing-engine.test.ts`).
- **Phase 8 (Scenario Pool, Performance Gate & Verification)**:
  - Authored `tests/scenarios/draft-scenarios.test.ts` validating root `fixture.json` (`PRJ-A` → `INV-1042` `amount_due = $376.25`; `PRJ-B` → `INV-1043` `amount_due = -$2,500.00`) and all 4 scenario fixtures.
  - Authored `tests/performance/draft-invoice.perf.test.ts` verifying `p99 < 200 ms` across 200 iterations of `draftInvoice`, `listDrafts`, and `getDraft` on `fixture.json` and a 1,000-entry stress dataset (total suite elapsed `~1.45 s`).
  - Audited JSDoc across all public exports in `src/`, ran `npm run typecheck` (0 errors), `npm run build` (clean), `npm test` (**8/8 test files, 60/60 tests passing**), and validated the `quickstart.md` CLI batch session against `fixture.json`.
  - Marked all 41 tasks (`T001`–`T041`) `[X]` in `specs/001-draft-invoice/tasks.md`.

---

## 2026-12-16 — `/speckit-converge` + Phase 9 `/speckit-implement` (`001-draft-invoice`)

### User prompt (summary)
- Run `/speckit-converge` on `001-draft-invoice`, then execute `/speckit-implement` for the appended convergence tasks and verify unit testing of draft invoice line-item reconciliation with totals and exact money breakdown.

### AI actions
- `/speckit-converge` identified 3 partial gaps (`F1` HIGH `FR-011` runtime numeric validation for custom `InvoicingStore`s; `F2` LOW enum validation in `validateWorkspace`; `F3` LOW `100%` expense write-down & unbilled date-boundary unit tests) and appended `Phase 9: Convergence` (`T042`–`T044`) to `specs/001-draft-invoice/tasks.md`.
- Implemented `T042`–`T044` and added explicit integer-cent line-item-to-totals & money-breakdown reconciliation unit tests (`PRJ-A` gross labor `$1,212.50`, overage `-$612.50`, net labor `$600.00`, taxable expenses `$255.20`, subtotal `$855.20`, tax `$21.05`, total `$876.25`, retainer `$500.00`, amount due `$376.25`; plus a mixed repeating-hour + write-down + multi-expense tax + 100% write-down + partial retainer breakdown) in `tests/unit/draft-invoice-service.test.ts`.
- Verified `npm run typecheck` (0 errors), `npm run build` (clean), and `npm test` (**8/8 test files, 65/65 tests passing**); marked `T042`–`T044` `[X]` in `specs/001-draft-invoice/tasks.md`.

---

## 2026-12-16 — `/speckit-clarify` Pass 4 (`retainer_auto_apply = false` & Omitted `retainer_balance`)

### User prompt (summary)
- Debug `fixture-test.json` failure when `client.retainer_balance` is omitted; default omitted `client.retainer_balance` to `0`; run `/speckit-clarify` to ensure `retainer_auto_apply = false` money calculations are exact and verified in unit and scenario tests.

### AI actions
- Made `Client.retainer_balance` optional (defaulting to `0` when omitted, while rejecting negative/non-numeric values) across `src/domain/types.ts`, `src/store/in-memory-store.ts`, `src/services/draft-invoice-service.ts`, `src/services/line-pricing-service.ts`, and `specs/001-draft-invoice/data-model.md`.
- Integrated Option A clarification into `specs/001-draft-invoice/spec.md` (`Clarifications`, `US4/AC3`, `FR-008`, `Key Entities`) and re-validated `specs/001-draft-invoice/checklists/requirements.md` (16/16 passing, 0 regressions).
- Expanded `tests/scenarios/fixtures/retainer-variants.json`, `tests/scenarios/draft-scenarios.test.ts`, and `tests/unit/draft-invoice-service.test.ts` to verify exact cent-level money breakdowns when `retainer_auto_apply = false` (full `PRJ-A` with Bill Max + write-downs + tax for both positive and omitted `retainer_balance`, plus positive fixed-fee progress).

---

## 2026-12-16 — `001-draft-invoice` review fixes (`PR #3`)

### Summary
- Closed all High and Medium findings (`H1`–`H3`, `M1`–`M6`) from [PR #1](https://github.com/kazim-rawjani/principal-takehome/pull/1) in [PR #3](https://github.com/kazim-rawjani/principal-takehome/pull/3) (tracked in `REVIEW_LOG.md`; Low items `L1`–`L2` intentionally left open):
  - Hardened workspace load validation in `src/store/in-memory-store.ts` (`invoices` schema, non-empty expense `category`, duplicate ID rejection for clients/projects/employees/time entries/expenses, `billed_to_date` sync with `roundPercentOfAmount`, `bigint` invoice ID sequence counter, and non-serializing error messages).
  - Enforced valid `billing_period` guards in `DraftInvoiceService.listDrafts` / `getDraft`, kept labor lines non-taxable when `tax.applies_to` excludes `"labor"`, added `roundPercentOfAmount` unit tests, and upgraded `vitest` to `^5.1.2` (`0` audit vulnerabilities).

---

## 2026-12-16 — Feature `002-post-invoice` full Spec Kit lifecycle (`PR #4`)

### User prompt (summary)
- Run the full Spec Kit workflow (`/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` → `/speckit-implement` → `/speckit-converge`) for **Post an Invoice**: produce balanced double-entry journal entries against `chart_of_accounts`, transition drafts to `posted`, enforce open accounting period rules, and prove cross-ledger money/number reconciliation.

### Clarifications resolved (`Q11`–`Q13`, synced to `ASSUMPTIONS.md`)
1. **Negative-total fixed-fee credits (`PRJ-B` `-$2,500.00`)**: Debit `4000` (Fee Revenue - Labor) and Credit `2300` (Unapplied Client Credits) rather than driving `1200` (AR) negative.
2. **Line-level write-downs**: Post printed net amounts to `4000` and `4100`, reserving `4900` (Billing Adjustments) strictly for Bill Max overage adjustments.
3. **Post-time recalculation**: Recalculate saved drafts against live store state when posting (handling sequential shared-retainer consumption) and reject with `EMPTY_DRAFT` if zero billable lines remain.

### AI actions
- Generated `specs/002-post-invoice/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/post-invoice-service.contract.md`, `quickstart.md`, `tasks.md`, `checklists/requirements.md` 16/16 passing) and resolved analysis findings (`I1`, `U1`, `C1`) before implementation.
- Implemented `src/services/journal-builder-service.ts` (`buildPostingJournalEntries`, `verifyJournalEntryBalanced`, `verifyTrialBalance`, `verifyPostedInvoiceReconciliation`), `src/services/post-invoice-service.ts` (`postInvoice`, `getInvoice`, `listJournalEntries`), store extensions (`accounting_periods`, `chart_of_accounts`, `journal_entries`, atomic `commitPostedInvoice`), and engine/CLI wiring (`post`, `get-invoice`, `list-journals`, batch `run`).
- Ran `/speckit-converge` → closed 3 partial gaps (`T032`–`T034`: exact 2 dp cent check in `verifyJournalEntryBalanced`, `voided` & closed-default-`invoice_date` tests, `runCli` JSDoc) → re-ran `/speckit-converge` (**Converged**, 0 findings).
- Verified `npm run typecheck`, `npm run build`, `npm test` (**12 test files, 99 tests passing**, including `PRJ-A` + `PRJ-B` `$5,748.29` trial balance, shared-retainer, mixed fixed-fee, zero-total edge cases, and `p99 < 200 ms` performance gate), and merged [PR #4](https://github.com/kazim-rawjani/principal-takehome/pull/4) into `master` (followed by `DESIGN.md`).


