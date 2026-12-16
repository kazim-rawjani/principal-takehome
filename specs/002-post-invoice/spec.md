# Feature Specification: Post an Invoice

**Feature Branch**: `002-post-invoice`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "create a new feature for \"Post an invoice\" that will produce balanced journal entries against the chart of accounts in the fixture and would also update the status of that draft invoice to be posted, add new unit tests that will have a good coverage for number / money alignment with draft invoice and posted joirnals along with all the expense, tax, retainer balances, fee etc. should reconcile."

## Clarifications

### Session 2026-12-16

- Q: When posting a negative-total fixed-fee credit invoice (such as `PRJ-B` for `-$2,500.00` after percent complete drops from `60%` to `55%`), which general ledger accounts should be debited and credited? → A: Option A — Debit `4000` (Fee Revenue - Labor) to reverse previously recognized fixed-fee revenue and Credit `2300` (Unapplied Client Credits) to record the client credit as a liability rather than driving `1200` (Accounts Receivable) negative.
- Q: When posting an invoice that contains written-down time entries (`TE-0406` at 20% off) or written-down expenses (`EX-0402` at 10% off), should journal revenue accounts `4000` and `4100` record the printed net line amounts or the gross pre-write-down amounts with write-downs debited to `4900`? → A: Option A — Post printed net line amounts directly to `4000` (`$1,212.50` on `PRJ-A`) and `4100` (`$255.20` on `PRJ-A`), reserving `4900` Billing Adjustments (`$612.50` Debit on `PRJ-A`) strictly for Bill Max overage adjustments so printed invoice lines reconcile 1-to-1 with general ledger accounts.
- Q: If workspace state changes after a draft was created (for example, posting a first project consumes part of the shared client retainer before a second project's draft is posted), how should posting the second draft handle the updated figures? → A: Option A — Recalculate lines, Bill Max overage, tax, retainer applied, and totals against live workspace state at posting time and commit those live reconciled figures (rejecting only if zero billable lines remain).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Post an Hourly Draft Invoice with Balanced Revenue, Adjustment, Tax, and Retainer Journals (Priority: P1)

A billing specialist selects an existing `draft` invoice for an hourly project (such as Harbor Library Renovation `PRJ-A` for April 1–14, 2026, drafted as `INV-1042`) and posts it into an open accounting period. Posting transitions the invoice's status from `draft` to `posted`, freezes its final line items and monetary totals, marks the included unbilled time entries and reimbursable expenses as `billed` linked to that invoice, updates the project's cumulative labor billed to date, deducts any automatically applied retainer from the client's retainer balance, and records balanced general ledger journal entries against the workspace chart of accounts so that every dollar of labor fee, Bill Max overage adjustment, expense revenue, sales tax payable, retainer application, and net accounts receivable reconciles to the exact cent.

**Why this priority**: Posting an hourly invoice with time, expenses, write-downs, a Bill Max cap, sales tax, and retainer application exercises the complete core accounting engine and delivers the primary financial ledger artifact required for client billing.

**Independent Test**: Can be fully tested by drafting `PRJ-A` for `2026-04-01` through `2026-04-14`, posting the resulting draft on `2026-04-14`, and verifying that: (1) invoice status changes to `posted` with totals identical to the reviewed draft (`$855.20` subtotal, `$21.05` tax, `$876.25` total, `$500.00` retainer applied, `$376.25` amount due), (2) two balanced journal entries are produced (`JE-1042-1` with Debits `$876.25` on `1200` + `$612.50` on `4900` = `$1,488.75` and Credits `$1,212.50` on `4000` + `$255.20` on `4100` + `$21.05` on `2100` = `$1,488.75`; `JE-1042-2` with Debit `$500.00` on `2200` and Credit `$500.00` on `1200`), (3) all 8 time entries and 3 expenses become `billed` with `invoice_id = INV-1042`, (4) `PRJ-A.labor_billed_to_date` increases by `$600.00` to `$10,000.00`, and (5) `CL-100.retainer_balance` decreases by `$500.00` to `$0.00`.

**Acceptance Scenarios**:

1. **Given** a saved `draft` invoice `INV-1042` for `PRJ-A` (`2026-04-01` through `2026-04-14`) with `$1,212.50` gross labor lines, `-$612.50` Bill Max overage adjustment, `$255.20` expense lines, `$21.05` sales tax, `$876.25` total, `$500.00` retainer applied, and `$376.25` amount due, and accounting period `2026-04` is `open`, **When** the specialist posts `INV-1042` on `2026-04-14`, **Then** `INV-1042` transitions to `posted` status with every printed line and summary figure preserved exactly as reviewed, and `INV-1042` no longer appears in the open drafts list.
2. **Given** `INV-1042` is posted on `2026-04-14`, **When** the specialist inspects the generated journal entries for `INV-1042`, **Then** two balanced entries exist:
   - `JE-1042-1` (dated `2026-04-14`, source `INV-1042`): Debits `1200` Accounts Receivable `$876.25` and `4900` Billing Adjustments `$612.50`; Credits `4000` Fee Revenue - Labor `$1,212.50`, `4100` Reimbursable Expense Revenue `$255.20`, and `2100` Sales Tax Payable `$21.05` (total Debits `$1,488.75` = total Credits `$1,488.75`).
   - `JE-1042-2` (dated `2026-04-14`, source `INV-1042`): Debits `2200` Client Retainers `$500.00`; Credits `1200` Accounts Receivable `$500.00` (total Debits `$500.00` = total Credits `$500.00`).
3. **Given** `INV-1042` is posted, **When** the specialist checks the sub-ledger and project/client balances, **Then** time entries `TE-0401` through `TE-0408` and expenses `EX-0401` through `EX-0403` all have status `billed` and `invoice_id = INV-1042`, `PRJ-A` `labor_billed_to_date` equals `$10,000.00` (reflecting `$600.00` net labor billed, equal to `4000` Credit minus `4900` Debit) with a corresponding billed-history entry for `INV-1042`, `CL-100` `retainer_balance` equals `$0.00`, and net `1200` Accounts Receivable posted for `INV-1042` (`$876.25` Debit minus `$500.00` Credit = `$376.25`) equals `INV-1042.amount_due`.
4. **Given** a draft hourly invoice with `$0.00` retainer applied (such as a client with `retainer_auto_apply = false` or `$0.00` retainer balance) and no Bill Max overage, **When** the draft is posted, **Then** only the single invoice posting journal entry (`JE-<num>-1`) is created with no `4900` line and no retainer journal entry (`JE-<num>-2`), and `1200` Accounts Receivable Debit equals `amount_due`.

---

### User Story 2 - Post a Fixed-Fee Draft Invoice Including Downward Percent-Complete Credit (Priority: P2)

A billing specialist posts a saved `draft` invoice for a fixed-fee project billed by percent complete — both when progress increases (positive incremental fee) and when the project manager has revised percent complete downward below what was already billed (such as Pine Street Masterplan `PRJ-B`, reduced from `60%` to `55%` on a `$50,000.00` fee for a `-$2,500.00` credit). Posting transitions the invoice to `posted`, updates the project's `percent_complete_billed` and `billed_to_date` to match current progress, marks any included unbilled expenses as `billed`, and produces balanced journal entries that record positive progress fees as revenue (`4000` Credit) against Accounts Receivable (`1200` Debit) and record net credit invoices as revenue reductions (`4000` Debit) against Unapplied Client Credits (`2300` Credit).

**Why this priority**: Fixed-fee progress billing — including the downward percent-complete credit on `PRJ-B` in the reference dataset — is the second required billing model and tests credit-side general ledger accounting against account `2300` (Unapplied Client Credits).

**Independent Test**: Can be tested independently by (a) drafting and posting `PRJ-B` (`60% → 55%`, `-$2,500.00` credit) on `2026-04-14` and verifying `INV-1043` becomes `posted`, a single balanced journal entry `JE-1043-1` Debits `4000` Fee Revenue - Labor `$2,500.00` and Credits `2300` Unapplied Client Credits `$2,500.00`, `PRJ-B.percent_complete_billed` updates to `55`, `PRJ-B.billed_to_date` updates to `$27,500.00`, and `CL-100.retainer_balance` is untouched; and (b) drafting and posting a positive fixed-fee progress increase (e.g., `60% → 75%`, `+$7,500.00`) with retainer auto-apply and verifying `1200` Debit, `4000` Credit, retainer journal `2200`/`1200`, and `billed_to_date` updated to `$37,500.00`.

**Acceptance Scenarios**:

1. **Given** a saved credit `draft` invoice for `PRJ-B` (`-$2,500.00` fixed-fee credit, `$0.00` tax, `-$2,500.00` total, `$0.00` retainer applied, `-$2,500.00` amount due), **When** the specialist posts the draft on `2026-04-14`, **Then** the invoice transitions to `posted`, a single balanced journal entry (`JE-<num>-1`) is created with Debit `4000` Fee Revenue - Labor `$2,500.00` and Credit `2300` Unapplied Client Credits `$2,500.00`, no retainer journal entry is created, `PRJ-B.percent_complete_billed` updates from `60` to `55`, `PRJ-B.billed_to_date` updates from `$30,000.00` to `$27,500.00`, and the client's retainer balance is unchanged.
2. **Given** a fixed-fee project with a positive incremental progress draft (e.g., `$50,000.00` fee, `60% → 75%` = `+$7,500.00`) and a client with `retainer_auto_apply = true` and `$500.00` retainer balance, **When** the draft is posted in an open period, **Then** `JE-<num>-1` Debits `1200` `$7,500.00` and Credits `4000` `$7,500.00`, `JE-<num>-2` Debits `2200` `$500.00` and Credits `1200` `$500.00`, `percent_complete_billed` updates to `75`, `billed_to_date` updates to `$37,500.00`, client `retainer_balance` becomes `$0.00`, and net `1200` Debit (`$7,000.00`) equals `amount_due`.
3. **Given** a fixed-fee project with a credit line (`-$2,500.00`) AND unbilled taxable expenses (`$200.00` expense line, `$16.50` tax, net total `-$2,283.50`), **When** the draft is posted in an open period, **Then** `JE-<num>-1` Debits `4000` `$2,500.00` and Credits `4100` `$200.00`, `2100` `$16.50`, and `2300` `$2,283.50` (total Debits `$2,500.00` = total Credits `$2,500.00`), the expense is marked `billed`, and `billed_to_date` reflects the fixed-fee reduction.
4. **Given** a fixed-fee project with a small credit line (`-$100.00`) AND larger taxable expenses (`$200.00` expense line, `$16.50` tax, net total `+$116.50`), **When** the draft is posted in an open period, **Then** `JE-<num>-1` Debits `1200` `$116.50` and `4000` `$100.00` and Credits `4100` `$200.00` and `2100` `$16.50` (total Debits `$216.50` = total Credits `$216.50`), and any eligible retainer applies against the positive `$116.50` total.

---

### User Story 3 - Enforce Open Accounting Period and Posting Eligibility Guards (Priority: P3)

Before committing any invoice or writing any journal entry, the system validates that the target invoice exists and is currently in `draft` status, that the posting date is valid and belongs to an `open` accounting period (never a `closed` period such as March 2026), that all required accounts exist in the chart of accounts, and that the live-recalculated draft still contains valid billable activity. Any validation failure rejects the posting atomically without altering invoice status, source entries, project totals, retainer balances, or journal entries.

**Why this priority**: Preventing postings into closed accounting periods is a binding financial control rule, and atomic rejection prevents partial or duplicate ledger corruption.

**Independent Test**: Can be tested independently by attempting to post a valid draft into closed period `2026-03` (e.g., `2026-03-20`), attempting to post into an unconfigured period (e.g., `2026-05-01`), attempting to re-post an already `posted` invoice (`INV-1041` or a freshly posted `INV-1042`), and attempting to post an unknown invoice ID — verifying in every case that a structured error is returned and that zero journal entries or state mutations occurred.

**Acceptance Scenarios**:

1. **Given** a valid saved `draft` invoice whose posting date (either the draft's `invoice_date` or an explicitly supplied posting date) falls in closed accounting period `2026-03` (`2026-03-01` through `2026-03-31`), **When** the specialist attempts to post the invoice, **Then** posting is rejected with a closed-period error, the invoice remains in `draft` status, and no journal entries or balance changes are written.
2. **Given** a valid saved `draft` invoice and a posting date that does not fall within any configured accounting period (e.g., `2026-05-01`), **When** the specialist attempts to post the invoice, **Then** posting is rejected with an unconfigured-period error and no state is mutated.
3. **Given** an already `posted` invoice (such as `INV-1041` or a draft that was already posted) or a `voided` invoice, **When** the specialist attempts to post it again, **Then** posting is rejected with an invalid-status error and no duplicate journal entries are created.
4. **Given** an unknown invoice ID, **When** the specialist attempts to post it, **Then** posting is rejected with a not-found error and no state is mutated.
5. **Given** a workspace missing a chart-of-accounts entry required by the draft's journal lines (e.g., `4900` missing when posting an invoice with a Bill Max overage), **When** the specialist attempts to post the draft, **Then** posting is rejected with a missing-account error and no partial mutations occur.

---

### User Story 4 - Preserve Cross-Ledger Reconciliation Across Multi-Invoice and Shared-Retainer Posting (Priority: P4)

When a client has multiple saved drafts across projects (or sequential drafts across periods) sharing one client retainer balance, posting each draft recalculates against live state at the moment of posting and freezes the exact resulting figures onto the posted invoice and journal entries. Across all posted invoices for a workspace, every financial dimension — draft-to-posted invoice totals, gross labor vs. Bill Max adjustments vs. `labor_billed_to_date`, fixed-fee progress/credits vs. `billed_to_date`, marked-up/written-down expenses vs. `4100`, sales tax vs. `2100`, retainer deductions vs. `2200`, unapplied client credits vs. `2300`, and net `1200` vs. `amount_due` — reconciles to the exact cent with zero drift and zero retainer over-application.

**Why this priority**: In real billing runs, specialists draft multiple projects before posting them in sequence; live recalculation at post time and full cross-ledger reconciliation prove that the money remains exact under multi-project interaction, not just single-invoice isolation.

**Independent Test**: Can be tested independently by (a) drafting two positive invoices for the same client sharing a `$500.00` retainer (e.g., `$300.00` and `$400.00`), posting the first (`$300.00` retainer applied, balance `$200.00`) and then posting the second (`$200.00` retainer applied, `$200.00` amount due, balance `$0.00`), verifying total `2200` Debits (`$500.00`) equal starting minus ending retainer balance and net `1200` Debits equal total `amount_due`; and (b) drafting both `PRJ-A` and `PRJ-B` from `fixture.json`, posting both in either order (`PRJ-A` then `PRJ-B`, or `PRJ-B` then `PRJ-A`), and verifying every account balance, invoice total, project billed total, and client retainer balance reconciles identically.

**Acceptance Scenarios**:

1. **Given** client `CL-100` has `$500.00` retainer (`retainer_auto_apply = true`) and two saved positive drafts (`$300.00` and `$400.00`), **When** the first draft is posted and then the second draft is posted, **Then** the first posted invoice applies `$300.00` retainer (`$0.00` amount due, client balance becomes `$200.00`), the second posted invoice dynamically recalculates at post time to apply only the remaining `$200.00` retainer (`$200.00` amount due, client balance becomes `$0.00`), total `2200` Debits across both invoices equal `$500.00`, and the client's retainer balance never becomes negative.
2. **Given** `PRJ-A` and `PRJ-B` from `fixture.json` are both drafted for `2026-04-01` through `2026-04-14`, **When** both drafts are posted on `2026-04-14` (in either order), **Then** the resulting posted invoices, generated journal entries, project billed totals (`PRJ-A`: `$10,000.00`; `PRJ-B`: `55%` / `$27,500.00`), client retainer balance (`$0.00`), and workspace trial balance (sum of all journal Debits = sum of all journal Credits) reconcile to `$0.00` discrepancy.
3. **Given** `INV-1042` (`PRJ-A`) has been posted, **When** a specialist attempts to draft `PRJ-A` again for the same date range `2026-04-01` through `2026-04-14`, **Then** no previously billed time entries or expenses are re-included (returning no billable items).

---

### User Story 5 - Inspect Posted Invoices and Ledger Journal Entries for Audit Reconciliation (Priority: P5)

After posting one or more invoices, a billing specialist or accountant can retrieve any posted invoice by its identifier and list journal entries (either the full workspace ledger or filtered by source invoice identifier) to audit every debit, credit, memo, posting date, and balance alignment against the printed invoice.

**Why this priority**: Giving operators and automated verification suites direct read access to posted invoices and journal entries completes the audit trail between client-facing invoices and general ledger postings.

**Independent Test**: Can be tested independently after posting `INV-1042` and `INV-1043` by retrieving each posted invoice by ID, listing journal entries filtered to `INV-1042` (2 entries) and `INV-1043` (1 entry), and listing all workspace journal entries (5 entries including pre-existing `JE-1041-1` and `JE-1041-2`) and verifying trial-balance equality across the full ledger.

**Acceptance Scenarios**:

1. **Given** `INV-1042` has been posted alongside pre-existing `INV-1041`, **When** the specialist retrieves `INV-1042` as an invoice, **Then** the frozen `posted` invoice snapshot (with `status = "posted"`, final `invoice_date`, itemized lines, and reconciled totals) is returned unchanged even if future transactions occur on the project or client.
2. **Given** `INV-1042` has been posted, **When** the specialist lists journal entries filtered by `source = INV-1042`, **Then** `JE-1042-1` and `JE-1042-2` are returned in deterministic creation order with balanced debit and credit lines.
3. **Given** pre-existing March entries (`JE-1041-1`, `JE-1041-2`) and newly posted April entries exist in the ledger, **When** the specialist lists all journal entries without a filter, **Then** all entries are returned in deterministic order and the sum of all debits across the ledger equals the sum of all credits to the exact cent.

---

### Edge Cases

- **Explicit posting date override vs. default date**: If an optional posting date is supplied when posting a draft, that posting date MUST be validated against open accounting periods, stored as the posted invoice's `invoice_date`, and used as the `date` on every generated journal entry; if omitted, the draft's `invoice_date` is used.
- **Boundary dates of open and closed periods**: A posting date equal to the start or end date of a `closed` period (`2026-03-01`, `2026-03-31`) MUST be rejected; a posting date equal to the start or end date of an `open` period (`2026-04-01`, `2026-04-30`) MUST be accepted.
- **Draft becomes empty before posting**: If a saved draft's underlying time entries/expenses were already billed elsewhere or a fixed-fee project's current percent complete was changed back to match `percent_complete_billed` before posting, live recalculation yields zero lines and posting MUST reject the request cleanly (no empty posted invoice, no journal entries).
- **Zero-total invoice with offsetting non-zero lines (Bill Max completely exhausted)**: When an hourly project already at its Bill Max (`$0.00` remaining headroom) has `$300.00` of new labor and `-$300.00` Bill Max overage (and no expenses), `total = $0.00`, `retainer_applied = $0.00`, `amount_due = $0.00`. Posting MUST transition the invoice to `posted`, mark the time entries `billed`, keep `labor_billed_to_date` unchanged (`+$0.00`), and produce a balanced `JE-<num>-1` with Debit `4900` `$300.00` and Credit `4000` `$300.00` (omitting zero-amount `1200`, `2100`, `4100` lines and omitting `JE-<num>-2`).
- **Zero-total invoice where every line is `$0.00` (e.g., 100% write-down)**: When all billable lines on a draft have `$0.00` printed amounts (so `total = $0.00` and every revenue/adjustment/tax bucket is `$0.00`), posting MUST transition the invoice to `posted`, mark source entries `billed` with `invoice_id`, and create `0` journal entries (never creating an empty or zero-dollar journal entry).
- **Full retainer coverage (`retainer_balance >= total`)**: When a client's retainer covers `100%` of a positive invoice total (`amount_due = $0.00`), `JE-<num>-1` still Debits `1200` for `total` and `JE-<num>-2` Debits `2200` and Credits `1200` for `total`, leaving net `1200 = $0.00 === amount_due` and reducing `retainer_balance` by `total`.
- **Retainer auto-apply disabled (`retainer_auto_apply = false`)**: Even when a client holds a positive retainer balance, posting applies `$0.00` retainer, produces no `JE-<num>-2` entry, leaves `client.retainer_balance` unchanged, and leaves `1200` Debit equal to `total === amount_due`.
- **Fractional hours and multi-expense tax rounding reconciliation**: Because journal entries are built strictly from the draft's already-rounded (2 dp) printed line amounts and printed 2 dp `tax` (never recomputed from unrounded inputs), rounding differences on fractional hours (`0.333333 × $150.00`) or multi-expense tax (`$255.20 × 8.25% = $21.054 → $21.05`) can NEVER cause an unbalanced journal entry or a penny mismatch between the printed invoice and the general ledger.
- **Line-level write-downs on time and expenses**: Written-down labor (`TE-0406` at 20% off → `$300.00`) and written-down expenses (`EX-0402` at 10% markup, 10% off → `$79.20`) post to `4000` and `4100` at their printed net client-visible amounts so `4000`, `4100`, and `4900` reconcile directly to the printed lines on the invoice.
- **Deterministic journal entry identifiers**: Journal entry IDs MUST follow `JE-<invoice_suffix>-1` (and `JE-<invoice_suffix>-2` when retainer is applied), matching `INV-1041` → `JE-1041-1`, `JE-1041-2`, and MUST guarantee uniqueness against any existing journal entries in the workspace.
- **Post-posting immutability**: Once an invoice transitions to `posted`, its frozen lines, totals, and journal entries MUST NOT change when subsequent drafts are created, retainer balances change, or project progress updates occur.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide an invoice-posting operation that accepts a draft invoice identifier (`invoice_id`) and an optional `posting_date` (defaulting to the draft's `invoice_date`), validates all posting preconditions, and returns the posted invoice alongside all newly generated journal entries.
- **FR-002**: System MUST verify that the referenced `invoice_id` exists and currently has `status = "draft"`. Attempting to post a non-existent invoice, an already `posted` invoice, or a `voided` invoice MUST fail with a structured error without mutating any workspace state.
- **FR-003**: System MUST validate the resolved posting date (`posting_date` when supplied, otherwise the draft's `invoice_date`) as a real calendar date (`YYYY-MM-DD`) and verify it falls inclusively within `[period.start, period.end]` of an accounting period whose `status` is `"open"`. Posting into a `"closed"` accounting period or outside any configured accounting period MUST be rejected with a structured error without mutating any workspace state.
- **FR-004**: At posting time, system MUST recompute the draft's lines, Bill Max overage adjustment, subtotal, tax, total, retainer applied, and amount due against current live workspace state (using the exact pricing and rounding rules established in the draft invoice specification) so the posted invoice reflects live unbilled entries, project billed totals, and available client retainer balance. If live recalculation produces zero billable lines, posting MUST be rejected with a structured error.
- **FR-005**: System MUST build the primary invoice posting journal entry (`JE-<invoice_suffix>-1`, `date = resolved_posting_date`, `source = invoice.id`, `memo = "Post invoice <invoice.id>"`) strictly from the finalized 2-decimal-place invoice line amounts and invoice tax using exact 2-decimal-place (`$0.01`) arithmetic:
  - Sum of `labor` and `fixed_fee` line amounts → Account `4000` (`Fee Revenue - Labor`): Credit if positive, Debit if negative, omitted if zero.
  - Sum of `overage_adjustment` line amounts → Account `4900` (`Billing Adjustments`): Debit for absolute magnitude if negative (Credit if positive), omitted if zero.
  - Sum of `expense` line amounts → Account `4100` (`Reimbursable Expense Revenue`): Credit if positive, Debit if negative, omitted if zero.
  - Invoice `tax` → Account `2100` (`Sales Tax Payable`): Credit if positive, omitted if zero.
  - Invoice `total` → if `total > 0`, Debit Account `1200` (`Accounts Receivable`) for `total`; if `total < 0`, Credit Account `2300` (`Unapplied Client Credits`) for `|total|`; if `total == 0`, neither `1200` nor `2300` line is emitted.
  - If all computed lines are zero (a pure `$0.00` invoice), no primary journal entry is created.
- **FR-006**: When `retainer_applied > 0` on the finalized invoice, system MUST build a second balanced journal entry (`JE-<invoice_suffix>-2`, `date = resolved_posting_date`, `source = invoice.id`, `memo = "Apply retainer to <invoice.id>"`) that Debits Account `2200` (`Client Retainers`) for `retainer_applied` and Credits Account `1200` (`Accounts Receivable`) for `retainer_applied`. When `retainer_applied == 0`, no retainer journal entry MAY be created.
- **FR-007**: Every generated journal entry MUST satisfy strict double-entry accounting invariants before being committed:
  - Every referenced account number MUST exist in the workspace's `chart_of_accounts`.
  - Every journal line MUST have non-negative 2-decimal-place `debit` and `credit` amounts where exactly one of `debit` or `credit` is strictly greater than `0` and the other is `0`.
  - Total debits MUST equal total credits to the exact cent (`sum(debits) == sum(credits)`).
  - Every journal entry ID MUST be unique within the workspace.
- **FR-008**: Upon passing all validations, system MUST commit all posting updates atomically:
  - Update the invoice record: set `status = "posted"`, set `invoice_date = resolved_posting_date`, and persist the frozen finalized `lines`, `subtotal`, `tax`, `total`, `retainer_applied`, and `amount_due`.
  - Append all generated journal entries (`0`, `1`, or `2` entries) to the workspace journal ledger.
  - Mark every source time entry and source expense referenced on the posted invoice lines as `status = "billed"` with `invoice_id = invoice.id`.
  - For an `hourly` project: increase `labor_billed_to_date` by the net labor billed on the invoice (`sum(labor line amounts) + sum(overage_adjustment line amounts)`), and append a `{ invoice_id, labor }` record to `billed_history` when labor lines were present.
  - For a `fixed_fee` project: when a `fixed_fee` line was posted, update `percent_complete_billed` to `percent_complete_current` and update `billed_to_date` to `billed_to_date + fixed_fee_line_amount` (equaling `round2(fee × percent_complete_current / 100)`).
  - For the owning client: decrease `retainer_balance` by `retainer_applied` (never allowing `retainer_balance` to fall below `$0.00`).
- **FR-009**: If any validation or invariant check fails during posting, system MUST abort without mutating any workspace entity (invoice, journal entries, time entries, expenses, projects, or client retainer balance).
- **FR-010**: System MUST guarantee exact penny-level numerical reconciliation between the draft invoice, the posted invoice, the generated journal entries, and updated balances across all dimensions:
  - Draft-to-posted alignment: when no state changes between drafting and posting, every line amount, `subtotal`, `tax`, `total`, `retainer_applied`, and `amount_due` on the posted invoice MUST match the reviewed draft identically.
  - Revenue & adjustment alignment: net `4000` credit minus `4900` debit equals net labor/fixed-fee billed on the invoice and equals the delta in `project.labor_billed_to_date` (hourly) or `project.billed_to_date` (fixed-fee).
  - Expense & tax alignment: `4100` credit equals exact sum of printed expense line amounts; `2100` credit equals printed `invoice.tax`.
  - Retainer alignment: `2200` debit equals `invoice.retainer_applied` equals the exact decrease in `client.retainer_balance`.
  - Receivable & credit alignment: for positive totals, net `1200` (`JE-1` Debit minus `JE-2` Credit) equals `invoice.amount_due`; for negative totals, `2300` Credit equals `|invoice.amount_due|`.
- **FR-011**: System MUST produce exact, verified postings for both sample projects in `fixture.json` over `2026-04-01` through `2026-04-14` when posted on `2026-04-14`:
  - `PRJ-A` (`INV-1042`): `status = "posted"`; `JE-1042-1` (Dr `1200` `$876.25`, Dr `4900` `$612.50`, Cr `4000` `$1,212.50`, Cr `4100` `$255.20`, Cr `2100` `$21.05`; balanced at `$1,488.75`); `JE-1042-2` (Dr `2200` `$500.00`, Cr `1200` `$500.00`; balanced at `$500.00`); `PRJ-A.labor_billed_to_date = $10,000.00`; `CL-100.retainer_balance = $0.00`; 8 time entries + 3 expenses marked `billed` with `INV-1042`.
  - `PRJ-B` (`INV-1043`): `status = "posted"`; `JE-1043-1` (Dr `4000` `$2,500.00`, Cr `2300` `$2,500.00`; balanced at `$2,500.00`); no retainer JE; `PRJ-B.percent_complete_billed = 55`; `PRJ-B.billed_to_date = $27,500.00`; `CL-100.retainer_balance` unchanged.
- **FR-012**: System MUST provide read operations to inspect posted invoices (by invoice identifier) and list journal entries (all entries or filtered by `source` invoice identifier) in deterministic order so operators and automated reconciliation checks can verify every posted invoice and full-ledger trial balance.
- **FR-013**: Automated unit and scenario verification suites MUST thoroughly cover posting behavior and money/number alignment across: hourly invoices with fractional hours, write-downs, markups, tax, Bill Max overage, and retainer application; fixed-fee positive progress and downward percent-complete credits (including mixed fixed-fee + expense invoices); zero-total invoices (Bill Max exhausted and 100% write-down); full, partial, disabled, and shared multi-project retainers; open vs. closed vs. missing accounting period enforcement; missing chart-of-accounts entries; duplicate posting rejection and atomicity on failure; and full draft-to-posted-to-journal-to-balance reconciliation.

### Key Entities *(include if feature involves data)*

- **Posted Invoice**: An immutable, finalized invoice record transitioned from `draft` to `posted` status, preserving its `invoice_date`, itemized client-visible lines, `subtotal`, `tax`, `total`, `retainer_applied`, and `amount_due`.
- **Journal Entry**: A balanced general ledger accounting record containing a unique identifier (`JE-<invoice_suffix>-<seq>`), posting `date`, `source` invoice identifier, `memo`, and two or more **Journal Lines** whose total debits strictly equal total credits.
- **Journal Line**: A single debit or credit entry referencing an `account` from the Chart of Accounts with non-negative 2-decimal-place `debit` and `credit` amounts (one positive, one zero).
- **Chart of Accounts**: The workspace directory of valid ledger accounts (`1100` Cash, `1200` Accounts Receivable, `2100` Sales Tax Payable, `2200` Client Retainers, `2300` Unapplied Client Credits, `4000` Fee Revenue - Labor, `4100` Reimbursable Expense Revenue, `4900` Billing Adjustments, `6100` Merchant Fees) against which all journal lines are validated.
- **Accounting Period**: A named date range (`start` through `end` inclusive) with status `open` or `closed` governing whether invoices and journal entries may be posted on a given date.
- **Billable Source Record (Time Entry / Expense)**: Underlying project work or cost record whose lifecycle status transitions from `unbilled` to `billed` and receives the posted `invoice_id` upon posting.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `100%` of generated journal entries across all test scenarios balance strictly (`sum(debits) == sum(credits)`) to the exact cent (`$0.01`), reference only valid accounts in the chart of accounts, and contain zero malformed or zero-dollar lines.
- **SC-002**: `100%` of posted invoices reconcile to `$0.00` discrepancy across every financial dimension: draft-to-posted invoice totals, gross labor (`4000`) and Bill Max adjustments (`4900`) vs. `labor_billed_to_date`, fixed-fee progress/credits (`4000`) vs. `billed_to_date`, expense lines vs. `4100`, sales tax vs. `2100`, retainer applied vs. `2200` and client `retainer_balance` delta, and net `1200` / `2300` vs. `amount_due`.
- **SC-003**: Posting `PRJ-A` (`INV-1042`) and `PRJ-B` (`INV-1043`) from `fixture.json` on `2026-04-14` reproduces every expected journal entry line, status update, billed-entry linkage, project balance (`$10,000.00` and `$27,500.00`), and client retainer balance (`$0.00`) with `0` penny discrepancies, and leaves the combined workspace trial balance (including `INV-1041`) balanced to `$0.00`.
- **SC-004**: `100%` of invalid posting attempts (closed accounting period such as March 2026, unconfigured period, already-posted/voided invoice, unknown invoice ID, empty recalculated draft, missing chart-of-accounts entry) are rejected atomically with `0` unintended state changes or partial journal entries.
- **SC-005**: `99%` of invoice posting requests (for typical fixture-sized invoices and stress-sized drafts up to 1,000 lines) complete in under `200` milliseconds.

## Assumptions

- Canonical business rules and product assumptions follow `ASSUMPTIONS.md`, `.specify/memory/constitution.md` (v2.0.0), `fixture.json` (`rules`), and `specs/001-draft-invoice/spec.md`.
- **Fixed-fee revenue account**: Fixed-fee progress charges and downward percent-complete credits post to Account `4000` (`Fee Revenue - Labor`), the sole fee revenue account in the chart of accounts (`4900` Billing Adjustments is reserved for contractual billing adjustments such as hourly Bill Max overages per `ASSUMPTIONS.md` A15).
- **Negative-total credit invoices**: When a posted invoice has a negative total (such as `PRJ-B` at `-$2,500.00`), the net credit owed to the client is credited to Account `2300` (`Unapplied Client Credits`, liability) rather than crediting `1200` (`Accounts Receivable`) into a negative asset balance. Automatic consumption of `2300` credits on future invoices is out of scope for this feature.
- **Line-level write-downs**: Consistent with `001-draft-invoice` (Clarification Q1), time entries and expenses with `write_down_pct` appear on client invoices at their net post-write-down amounts and post to `4000` / `4100` at those same printed net amounts so invoice lines and ledger revenue reconcile directly without hidden adjustments.
- **Separate retainer journal entry**: Matching `INV-1041` (`JE-1041-1` and `JE-1041-2`) in `fixture.json`, retainer application is always recorded as a distinct second journal entry (`Dr 2200 / Cr 1200`) rather than netted directly inside `JE-*-1`.
- **Single-currency workspace**: All posted invoices and journal entries use the workspace currency (`USD` in `fixture.json`); currency conversion is out of scope.
- **Scope boundary**: Voiding posted invoices (including voiding `INV-1041` with open-period reversing entries), closing accounting periods (manual or auto-close), and recording client cash payments / merchant fees (`1100`, `6100`) are explicitly out of scope for this feature and belong to subsequent modular feature specifications.
