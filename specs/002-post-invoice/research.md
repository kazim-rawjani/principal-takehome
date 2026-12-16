# Research & Technical Decisions: Post an Invoice (`002-post-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)  
**Constitution**: `.specify/memory/constitution.md` v2.0.0

## Decision 1: Pure Integer-Cent Journal Builder & Universal Double-Entry Balance Proof

- **Decision**: Implement a pure, stateless `journal-builder-service.ts` module (`src/services/journal-builder-service.ts`) that constructs `JE-<suffix>-1` (invoice posting) and optional `JE-<suffix>-2` (retainer application) strictly from finalized 2-decimal-place invoice lines, printed `tax`, `total`, and `retainer_applied` converted to exact `Cents` (`bigint` via `src/lib/money.ts`).
- **Rationale**:
  - Operating solely on already-rounded printed invoice line amounts and invoice tax eliminates any possibility of penny drift between the client-visible invoice and general ledger postings, even for fractional-hour time entries (`0.333333 × $150.00`) or multi-expense sales tax (`$255.20 × 8.25% = $21.054 → $21.05`).
  - Account mapping follows the confirmed chart-of-accounts rules (`ASSUMPTIONS.md` A9, A15, Q11, Q12):
    - `labor` + `fixed_fee` lines → Account `4000` (`Fee Revenue - Labor`): Credit if `> 0n`, Debit if `< 0n`, omit if `0n`.
    - `overage_adjustment` lines → Account `4900` (`Billing Adjustments`): Debit `|amount|` if `< 0n` (Credit if `> 0n`), omit if `0n`.
    - `expense` lines → Account `4100` (`Reimbursable Expense Revenue`): Credit if `> 0n`, Debit if `< 0n`, omit if `0n`.
    - Invoice `tax` → Account `2100` (`Sales Tax Payable`): Credit if `> 0n`, omit if `0n`.
    - Invoice `total` → Debit Account `1200` (`Accounts Receivable`) if `> 0n`, Credit Account `2300` (`Unapplied Client Credits`) if `< 0n`, omit if `0n`.
    - When `retainer_applied > 0n`: second entry `JE-<suffix>-2` Debits `2200` (`Client Retainers`) and Credits `1200` (`Accounts Receivable`) for `retainer_applied`.
  - **Algebraic balance guarantee**: Because `total = labor_sum + overage_sum + expense_sum + tax` in exact `Cents`, every term contributing `+X` to `(Credits - Debits)` is offset identically by `-total` from the `1200` Debit (`total > 0`) or `2300` Credit (`total < 0`), so `sum(debits) === sum(credits)` holds identically across positive hourly, positive fixed-fee, downward fixed-fee credit, mixed credit+expense, and zero-total (Bill Max exhausted) invoices.
  - Zero-dollar lines are never emitted; if all buckets are `0n` (e.g., 100% write-down invoice with `$0.00` total), `0` journal entries are produced instead of an empty entry.
- **Alternatives Considered**:
  - Re-deriving pre-write-down gross revenue and debiting `4900` for line write-downs: Rejected during `/speckit-clarify` Q2 (user confirmed Option A: post printed net amounts to `4000`/`4100` and reserve `4900` strictly for Bill Max overage so printed lines reconcile 1-to-1 with GL revenue).
  - Crediting `1200` Accounts Receivable on negative-total invoices: Rejected during `/speckit-clarify` Q1 (user confirmed Option A: Credit `2300` Unapplied Client Credits to avoid negative AR and use the chart-of-accounts liability account).
  - Netting retainer directly inside `JE-<suffix>-1`: Rejected — `fixture.json` (`INV-1041`) explicitly models invoice posting (`JE-1041-1`) and retainer application (`JE-1041-2`) as two distinct balanced journal entries.

## Decision 2: Single Shared Live-Draft Computation Pipeline

- **Decision**: Extract or expose the pure live draft computation (`computeLiveDraftInvoice`) from `DraftInvoiceService` so `draftInvoice`, `listDrafts`, `getDraft`, and `postInvoice` all invoke the exact same calculation pipeline against live store state.
- **Rationale**:
  - Directly satisfies `/speckit-clarify` Q3 Option A (`FR-004`): posting recalculates lines, Bill Max overage, tax, retainer applied, and totals against live state at post time, ensuring sequential multi-project posting sharing one client retainer (`CL-100`) never over-applies the retainer and stays 100% consistent with `listDrafts` and `getDraft`.
  - Eliminates any possibility of divergence between draft pricing and post-time pricing because both paths share one pure function.
  - If live recalculation produces `0` lines (e.g., source entries were already billed elsewhere or fixed-fee current percent reverted to billed percent), `postInvoice` rejects with `EMPTY_DRAFT` before any mutations occur.
- **Alternatives Considered**:
  - Copying calculation logic into `PostInvoiceService`: Rejected — creates maintenance drift and violates Constitution Principle III (keep code simple and clear).
  - Posting the stale saved draft snapshot without recalculation: Rejected during `/speckit-clarify` Q3.

## Decision 3: Atomic Commit Seam on `InvoicingStore`

- **Decision**: Extend the narrow `InvoicingStore` interface with read methods for accounting periods, chart of accounts, and journal entries, plus a single atomic write method `commitPostedInvoice(commit: PostInvoiceCommitPayload): void` implemented in `InMemoryInvoicingStore`.
- **Rationale**:
  - `PostInvoiceService` runs every validation check (invoice existence, `draft` status, valid posting date, open accounting period, non-empty live recalculation, required chart-of-accounts existence, journal balance verification, unique journal entry IDs, non-negative retainer balance, unbilled source entries) BEFORE calling `store.commitPostedInvoice(...)`.
  - Inside `InMemoryInvoicingStore.commitPostedInvoice(...)`, all mutations (freeze invoice as `"posted"` with updated `invoice_date`, append journal entries, mark referenced time entries and expenses `"billed"` with `invoice_id`, update `HourlyProject.labor_billed_to_date` + `billed_history` or `FixedFeeProject.percent_complete_billed` + `billed_to_date`, and deduct `Client.retainer_balance`) execute synchronously in one in-memory commit step after pre-checking internal target references.
  - Keeps the store embeddable (`ASSUMPTIONS.md` A23): a future host platform backed by a relational DB can implement `commitPostedInvoice` inside a single SQL transaction without modifying any domain logic in `PostInvoiceService`.
- **Alternatives Considered**:
  - Multiple granular mutator calls (`updateInvoice`, `addJournalEntry`, `markEntriesBilled`, `updateProject`, `updateClient`) invoked sequentially from `PostInvoiceService`: Rejected — harder to guarantee atomicity if an intermediate step fails and creates a chatty non-transactional store interface.

## Decision 4: Backward-Compatible Workspace Loading for Periods, Chart of Accounts, and Pre-Existing Journals

- **Decision**: Extend `InMemoryInvoicingStore.fromWorkspaceData` to validate and store `accounting_periods`, `chart_of_accounts`, and `journal_entries` whenever present in `WorkspaceData`, while keeping all three optional (defaulting to empty arrays `[]`) when omitted.
- **Rationale**:
  - Preserves `100%` backward compatibility with all existing `001-draft-invoice` unit tests and scenario fixtures (`tests/scenarios/fixtures/*.json`), which omit `accounting_periods`, `chart_of_accounts`, and `journal_entries`.
  - When provided (such as in root `fixture.json` and all new `002-post-invoice` scenario fixtures), the store validates:
    - `accounting_periods`: unique `period` IDs, valid ISO `start <= end`, status `"open" | "closed"`, no overlapping date ranges across periods.
    - `chart_of_accounts`: unique non-empty `number`, non-empty `name`, valid `AccountType`.
    - `journal_entries`: unique non-empty `id`, valid ISO `date`, non-empty `source`, string `memo`, non-empty `lines` with valid non-negative 2 dp `debit`/`credit` amounts (one positive, one zero) and balanced debits === credits.
  - Attempting to post in a workspace lacking a matching open period or required account returns `ACCOUNTING_PERIOD_NOT_FOUND` or `ACCOUNT_NOT_FOUND` cleanly.
- **Alternatives Considered**:
  - Requiring `accounting_periods` and `chart_of_accounts` on every workspace load: Rejected — would unnecessarily break existing `001-draft-invoice` scenario fixtures that only test drafting.

## Decision 5: Cross-Ledger Reconciliation Verifier & Comprehensive Test Matrix

- **Decision**: Provide pure verification helpers (`verifyJournalEntryBalanced`, `verifyTrialBalance`, and `verifyPostedInvoiceReconciliation`) alongside `journal-builder-service.ts`, and organize automated tests across four layers:
  1. `tests/unit/journal-builder-service.test.ts` — unit tests for every journal construction path, account mapping, balance invariant, zero-total invoices, mixed credit+expense invoices, and ID derivation.
  2. `tests/unit/post-invoice-service.test.ts` — unit tests for every public method (`postInvoice`, `getInvoice`, `listJournalEntries`) and every validation/error/atomicity guard.
  3. `tests/scenarios/post-scenarios.test.ts` + new JSON fixtures in `tests/scenarios/fixtures/` — end-to-end money & balance reconciliation proofs for `fixture.json` (`PRJ-A` + `PRJ-B` in both orders, full workspace trial balance with `INV-1041`), sequential shared-retainer posting, Bill Max exhausted (`$0.00` net), 100% write-down (`$0.00` lines), mixed credit+expense fixed-fee, retainer auto-apply disabled / full cover / partial, and closed/missing period guards.
  4. `tests/performance/post-invoice.perf.test.ts` — Constitution Principle IV proof that `postInvoice`, `getInvoice`, and `listJournalEntries` hold `p99 < 200 ms` on both fixture-scale and 1,000-line stress datasets.
- **Rationale**:
  - Directly satisfies Constitution Principle VI (unit tests for every public method + scenario pool), Constitution Principle IV (`p99 < 200 ms`), and the user's explicit priority on thorough money/number alignment and reconciliation coverage across draft invoices, posted invoices, journal entries, expenses, tax, retainer balances, and fees.
- **Alternatives Considered**:
  - Only testing `PRJ-A` and `PRJ-B` happy paths: Rejected — misses multi-project shared retainer consumption, mixed-sign fixed-fee+expense journals, zero-total invoices, and atomic failure rollback proofs.
