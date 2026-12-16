# Feature Specification: Draft Project Invoice

**Feature Branch**: `001-draft-invoice`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Create a feature to Draft an invoice for a project and a date range: lines, subtotal, tax, retainer applied, amount due. Sample data provided in fixture.json to Produce drafts for PRJ-A and PRJ-B for April 1–14."

## Clarifications

### Session 2026-12-16

- Q: How should written-down time entries (`TE-0406` at 20% off) and expenses (`EX-0402` at 10% off) appear on the printed client invoice so every client-visible line reconciles cleanly with the total? → A: Option A — Print the net effective (post-write-down) rate and net line amount directly on the line (e.g., `TE-0406`: `3.0 × $100.00 = $300.00`; `EX-0402`: `1 × $79.20 = $79.20`), with no separate write-down line shown to the client.
- Q: When an invoice has multiple taxable expense lines, should invoice sales tax be computed once on the sum of printed taxable line amounts or by rounding tax on each line separately and summing? → A: Option A — Compute invoice sales tax once on the sum of printed (2 dp) taxable line amounts (`round2(sum(taxable_line_amounts) × tax.rate_pct / 100)`), rounded half-up to 2 decimal places.
- Q: Should a generated draft invoice be saved in the engine's invoice list with `draft` status so it can later be posted by its invoice ID, and what should happen if a specialist drafts the same project again before posting? → A: Option A — Save the draft in `draft` status with a sequential invoice ID (e.g., `INV-1042`); if an unposted draft already exists for the same project, supersede/replace it with the fresh draft.
- Q: When a billing specialist lists saved draft invoices for review before choosing one to post, what level of detail and filtering should the list operation provide? → A: Option B — Provide a summary list of saved `draft` invoices (`id`, `project_id`, `client_id`, `invoice_date`, `subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`, `line_count`) plus a single-draft review lookup by invoice ID that returns the full itemized lines and totals.
- Q: When listing or reviewing a previously saved draft invoice after underlying client or project state has changed, should the system return the saved draft snapshot as drafted or dynamically recalculate its amounts on read? → A: Option C — Dynamically recalculate lines, Bill Max overage, tax, retainer applied, and totals from live state on every list and review read (preserving the draft's invoice ID and billing period without mutating underlying unbilled entries or balances).
- Q: In `fixture.json`, `retainer_auto_apply` appears only on the `client` object (`client.retainer_auto_apply = true`); should automatic retainer application be governed strictly by that client-level flag, or should project-level or per-draft request overrides also be supported? → A: Option A — Govern automatic retainer application exclusively from `client.retainer_auto_apply`; when `true`, automatically apply `min(client.retainer_balance, total)` for positive totals, and when `false` (or omitted), apply `$0.00` with no per-project or per-draft override.
- Q: When `client.retainer_auto_apply` is `false` (including when `client.retainer_balance` is omitted or positive), how should `retainer_applied` and the draft money breakdown be specified and verified? → A: Option A — Always emit `"retainer_applied": 0`, treat omitted `client.retainer_balance` as `0`, keep all line/overage/subtotal/tax/total calculations identical so `amount_due === total`, and verify full hourly (Bill Max + write-downs + tax) and fixed-fee cases with `retainer_auto_apply: false` in unit and scenario tests.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Draft an Hourly Project Invoice with Time, Expenses, Write-Downs, and Tax (Priority: P1)

A billing specialist selects an hourly project and a billing date range (such as Harbor Library Renovation `PRJ-A` for April 1–14, 2026) to generate a client-ready draft invoice. The draft gathers all unbilled time entries and unbilled expenses recorded within that date range, calculates each line using employee bill rates, expense markups, and any line-level write-down percentages, computes sales tax on taxable expense lines only, and presents lines, subtotal, tax, retainer applied, and amount due so the specialist can review before posting.

**Why this priority**: Hourly time-and-expense billing is the core revenue workflow for professional-services engagements and establishes the foundational line calculation, rounding, tax, and invoice total reconciliation rules.

**Independent Test**: Can be fully tested by requesting a draft invoice for an hourly project with unbilled time entries (including fractional hours and write-downs) and unbilled expenses (including markup and write-downs) over a date range, and verifying every printed line amount, subtotal, tax, total, and amount due reconciles exactly to the cent.

**Acceptance Scenarios**:

1. **Given** an hourly project (`PRJ-A`) with unbilled time entries and unbilled expenses dated between `2026-04-01` and `2026-04-14`, plus already-billed March entries outside that range, **When** a draft invoice is requested for `PRJ-A` covering `2026-04-01` through `2026-04-14`, **Then** only the unbilled entries dated within `2026-04-01` through `2026-04-14` inclusive appear on the draft, and previously billed entries are excluded.
2. **Given** unbilled time entries with fractional hours (such as `0.333333` hours at `$150.00`/hr) and a time entry carrying a `20%` write-down (`3.0` hours at `$125.00`/hr), **When** the draft invoice is generated, **Then** each labor line amount is computed from hours times employee bill rate minus any write-down percentage and rounded half-up to 2 decimal places (`$50.00` for each `0.333333`-hour entry and `$300.00` for the written-down entry), and labor lines are marked non-taxable.
3. **Given** unbilled expenses carrying a `10%` markup (`$40.00`, `$80.00` with a `10%` write-down, and `$120.00`) and a tax rate of `8.25%` applicable to expenses only, **When** the draft invoice is generated, **Then** each expense line applies markup before write-down (`$44.00`, `$79.20`, and `$132.00`), tax is calculated on the post-markup, post-write-down expense lines only (`$21.05` total tax), and the invoice total equals the exact sum of all client-visible line amounts plus printed tax.
4. **Given** a generated draft invoice, **When** the specialist inspects the underlying project state before posting, **Then** the draft carries a `draft` status, source time entries and expenses remain `unbilled`, and project billed-to-date totals and client retainer balance remain unchanged.

---

### User Story 2 - Enforce Labor Bill Max (Not-to-Exceed) via Overage Adjustment (Priority: P2)

When an hourly project has a labor-only Bill Max (not-to-exceed) cap and the unbilled labor in the date range would push cumulative labor billed above that cap, the draft invoice still itemizes every full labor line for transparency and appends a separate negative Billing Adjustments line labeled as an overage so net client labor billed stays within the cap while reimbursable expenses continue to bill outside the cap.

**Why this priority**: Not-to-exceed caps are a contractual obligation; overbilling a client violates the agreement, while hiding actual hours worked prevents internal reporting and transparent client communication.

**Independent Test**: Can be tested independently with `PRJ-A` (`$10,000.00` labor Bill Max, `$9,400.00` labor billed to date leaving `$600.00` headroom, and `$1,212.50` of unbilled April labor plus `$255.20` of expenses) by verifying all labor lines appear, a `-$612.50` non-taxable overage adjustment line is added, net labor equals `$600.00`, expenses remain uncapped at `$255.20`, subtotal equals `$855.20`, tax equals `$21.05`, and total equals `$876.25`.

**Acceptance Scenarios**:

1. **Given** an hourly project (`PRJ-A`) with a `$10,000.00` labor Bill Max and `$9,400.00` labor already billed to date (`$600.00` remaining headroom) and `$1,212.50` of unbilled labor in April 1–14, **When** a draft invoice is generated, **Then** all eight unbilled labor lines appear at their calculated amounts, a negative non-taxable Billing Adjustments line of `-$612.50` labeled as a Bill Max overage is appended, and net labor included in the subtotal equals `$600.00`.
2. **Given** the same capped hourly project also has `$255.20` of unbilled reimbursable expenses, **When** the draft invoice is generated, **Then** the expenses are billed in full outside the labor cap, the subtotal equals `$855.20` (`$600.00` net labor plus `$255.20` expenses), tax equals `$21.05`, and total equals `$876.25`.
3. **Given** an hourly project whose labor billed to date has already reached or exceeded its Bill Max (`$0.00` remaining headroom) and new unbilled labor exists in the date range, **When** a draft invoice is generated, **Then** the overage adjustment offsets `100%` of the new labor lines so net new labor is `$0.00`, while any unbilled expenses still bill normally.
4. **Given** an hourly project whose unbilled labor fits within the remaining Bill Max headroom (or a project with no Bill Max), **When** a draft invoice is generated, **Then** no overage adjustment line is added.

---

### User Story 3 - Draft a Fixed-Fee Percent-Complete Invoice Including Over-Billing Credit (Priority: P3)

A billing specialist requests a draft invoice for a fixed-fee project billed by percent complete (such as Pine Street Masterplan `PRJ-B` for April 1–14, 2026). The draft calculates the difference between the fee earned at the current percent complete and the amount previously billed. When current percent complete exceeds previously billed percent, the draft bills the positive incremental fee; when the project manager has revised percent complete downward below what was already billed (`55%` vs `60%` on a `$50,000.00` fee), the draft issues a negative credit line (`-$2,500.00`) so cumulative billing aligns with actual progress.

**Why this priority**: Fixed-fee progress billing is the second contract model in the firm's portfolio, and handling downward percent-complete revisions cleanly prevents silent overbilling.

**Independent Test**: Can be tested independently by drafting `PRJ-B` (`$50,000.00` fee, `60%` / `$30,000.00` billed to date, `55%` current) and verifying a single non-taxable credit line of `-$2,500.00`, subtotal `-$2,500.00`, tax `$0.00`, retainer applied `$0.00`, and amount due `-$2,500.00`; plus a separate case where current percent exceeds billed percent (e.g., `60%` → `75%` producing a `+$7,500.00` draft).

**Acceptance Scenarios**:

1. **Given** a fixed-fee project (`PRJ-B`) with a `$50,000.00` fee, `60%` (`$30,000.00`) billed to date, and current progress updated to `55%` (`$27,500.00` earned), **When** a draft invoice is requested for `2026-04-01` through `2026-04-14`, **Then** the draft contains a non-taxable fixed-fee credit line of `-$2,500.00`, subtotal `-$2,500.00`, tax `$0.00`, total `-$2,500.00`, retainer applied `$0.00`, and amount due `-$2,500.00`.
2. **Given** a fixed-fee project with a `$50,000.00` fee, `60%` (`$30,000.00`) billed to date, and current progress at `75%` (`$37,500.00` earned), **When** a draft invoice is requested, **Then** the draft contains a non-taxable fixed-fee progress line of `$7,500.00`, subtotal `$7,500.00`, tax `$0.00`, and total `$7,500.00`.
3. **Given** a fixed-fee project where current percent complete equals previously billed percent complete and there are no unbilled expenses in the date range, **When** a draft invoice is requested, **Then** the system reports that there is nothing billable to draft (zero-line / empty billing result) rather than producing a spurious non-zero invoice.

---

### User Story 4 - Automatically Apply Client Retainer to Draft Invoices (Priority: P4)

When drafting an invoice for a client with automatic retainer application enabled and a positive available retainer balance, the draft applies the retainer after tax to reduce the client's amount due. If the retainer balance is smaller than the invoice total, the entire available balance is applied; if the invoice total is zero or negative (such as a credit draft), no retainer is applied.

**Why this priority**: Automatic retainer application is an explicit client billing rule and directly determines the client-facing `amount_due` on the `PRJ-A` draft (`$876.25` total minus `$500.00` retainer = `$376.25` due).

**Independent Test**: Can be tested independently across four retainer states: auto-apply enabled with balance less than total (`$500.00` against `$876.25` → `$376.25` due), auto-apply enabled with balance greater than total (capped at invoice total → `$0.00` due), auto-apply disabled (`$0.00` applied), and credit/negative invoice total (`$0.00` applied).

**Acceptance Scenarios**:

1. **Given** client `CL-100` has `retainer_auto_apply = true` and a `$500.00` retainer balance, and the `PRJ-A` April 1–14 draft has total `$876.25` (`$855.20` subtotal plus `$21.05` tax), **When** the draft is generated, **Then** `retainer_applied` equals `$500.00` and `amount_due` equals `$376.25`.
2. **Given** a client with `retainer_auto_apply = true` and a `$1,000.00` retainer balance, and a draft invoice whose total (including tax) is `$450.00`, **When** the draft is generated, **Then** `retainer_applied` equals `$450.00` and `amount_due` equals `$0.00`.
3. **Given** a client with `retainer_auto_apply = false` (whether `retainer_balance` is positive, `$0.00`, or omitted), **When** a draft invoice is generated (including full hourly drafts with write-downs, Bill Max overage, and taxable expenses, or fixed-fee drafts), **Then** `retainer_applied` is always emitted as `$0.00`, all line, overage, `subtotal`, `tax`, and `total` calculations remain unaffected, and `amount_due` equals the exact invoice `total`.
4. **Given** a credit draft invoice with a negative total (such as `PRJ-B` at `-$2,500.00`) for a client with a `$500.00` retainer balance and `retainer_auto_apply = true`, **When** the draft is generated, **Then** `retainer_applied` equals `$0.00` and `amount_due` equals `-$2,500.00`.

---

### User Story 5 - List and Review Saved Draft Invoices Before Posting (Priority: P5)

After generating one or more draft invoices (such as drafts for `PRJ-A` and `PRJ-B`), a billing specialist lists all saved drafts to see a concise summary of each candidate invoice (`id`, `project_id`, `client_id`, `invoice_date`, `subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`, and `line_count`), selects a specific draft by its invoice ID to review every itemized line in full, and then uses that invoice ID to post the chosen invoice at a later step.

**Why this priority**: Supporting review-then-select bridges draft generation and posting so operators can inspect multiple pending drafts without accidentally posting the wrong project or unreviewed amounts.

**Independent Test**: Can be tested independently by generating drafts for `PRJ-A` and `PRJ-B`, calling the draft-list operation to verify both summaries appear (and posted/voided invoices such as `INV-1041` are excluded), and retrieving each draft by its ID to confirm full itemized lines and totals are returned.

**Acceptance Scenarios**:

1. **Given** saved `draft` invoices exist for `PRJ-A` (`INV-1042`) and `PRJ-B` (`INV-1043`), alongside posted invoice `INV-1041`, **When** the specialist lists saved drafts, **Then** only `draft` invoices (`INV-1042` and `INV-1043`) are returned in deterministic order with summary fields (`id`, `project_id`, `client_id`, `invoice_date`, `subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`, `line_count`), and posted/voided invoices are excluded.
2. **Given** saved draft `INV-1042` exists, **When** the specialist retrieves `INV-1042` for review, **Then** the full draft invoice is returned freshly recalculated against live state (including all itemized lines, billing period, currency, subtotal, tax, total, retainer applied, and amount due) while retaining invoice ID `INV-1042`.
3. **Given** two saved drafts exist for the same client and the first draft is subsequently posted (reducing the client's available retainer balance), **When** the specialist lists or retrieves the remaining saved draft, **Then** its `retainer_applied` and `amount_due` reflect the client's updated live retainer balance automatically.
4. **Given** no saved `draft` invoices exist, **When** the specialist lists saved drafts, **Then** an empty list is returned without error.
5. **Given** the specialist requests a draft by an unknown ID or by an ID belonging to a non-draft invoice (such as posted `INV-1041`), **When** the lookup runs, **Then** the system returns a clear not-found / not-a-draft error.

---

### Edge Cases

- **Invalid date range**: If `start_date` is after `end_date`, or either date is malformed, drafting MUST reject the request with a clear validation error.
- **Unknown project or missing employee**: If the requested `project_id` does not exist, or an unbilled time entry references an unknown `employee_id`, drafting MUST reject the request with a clear error rather than producing partial or zero-rated lines.
- **No billable activity in range**: If an hourly project has no unbilled time entries or expenses in `[start_date, end_date]` (or a fixed-fee project has `percent_complete_current == percent_complete_billed` and no unbilled expenses), the system MUST return a clear no-billable-items result instead of silently inventing lines, and MUST leave any pre-existing open `draft` invoice for that project untouched.
- **Repeating decimal hours & penny rounding**: Entries such as `0.333333` hours × `$150.00` (`49.99995`) MUST use exact decimal math and half-up rounding to 2 decimal places (`$50.00`), ensuring printed line amounts sum cleanly to `subtotal` and `subtotal + tax === total` without floating-point drift.
- **100% write-down**: A time entry or expense with `write_down_pct = 100` produces a `$0.00` line amount (and `$0.00` tax) without causing division or negative-amount errors.
- **Expenses on a fixed-fee project**: If unbilled reimbursable expenses exist for a fixed-fee project within the date range, they are included alongside the fixed-fee progress line, carry markup/write-down/tax per the standard expense rules, and contribute to subtotal, tax, and total.
- **Shared client retainer across multiple drafts before posting**: Because drafting does not commit or deduct the client's retainer balance, drafting `PRJ-A` and `PRJ-B` in the same session calculates each draft against the client's current available balance; final consumption and order enforcement occur when invoices are posted.
- **Date boundary inclusivity**: Entries dated on `start_date` or `end_date` exactly MUST be included; entries one day before `start_date` or one day after `end_date` MUST be excluded.
- **Existing draft or prior billed items**: Only `unbilled` entries are selected; `billed` entries (such as March items attached to `INV-1041`) are never re-included unless previously unbilled by a void. If a specialist re-drafts a project that already has an open `draft` invoice, the new draft replaces the prior open draft so no duplicate open drafts accumulate for the same project.
- **Saved draft becomes empty after live state changes**: Because listing and reviewing dynamically recalculate saved drafts from live state, if all underlying entries of a saved draft have since been billed or a fixed-fee project's current percent complete now equals billed percent complete, recalculation yields `line_count = 0` and `$0.00` totals (making it visibly non-postable on review).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST accept a project identifier and an inclusive date range (`start_date` to `end_date`), plus an optional draft invoice date (defaulting to the current simulated business date), and produce a structured draft invoice for that project.
- **FR-002**: For hourly projects, system MUST select all time entries and expenses belonging to the project whose status is `unbilled` and whose date falls within `[start_date, end_date]` inclusive, ordered deterministically (chronologically by entry date, then by entry identifier).
- **FR-003**: System MUST compute each labor line using exact decimal arithmetic according to the pecking order: `base = hours × employee.bill_rate`, then apply write-down `base × (1 − write_down_pct / 100)` (defaulting `write_down_pct` to `0` when absent), rounded half-up to 2 decimal places (`$0.01`). The client-visible line MUST display the net effective rate (`round2(employee.bill_rate × (1 − write_down_pct / 100))`, e.g., `$100.00` for `TE-0406`) and the net line amount computed from exact unrounded base before 2 dp rounding (`$300.00` for `TE-0406`), with no separate write-down line shown to the client. Labor lines MUST be marked `taxable = false`.
- **FR-004**: System MUST compute each expense line using exact decimal arithmetic according to the pecking order: `base = cost`, then apply markup `base × (1 + markup_pct / 100)` (defaulting `markup_pct` to `0` when absent), then apply write-down `× (1 − write_down_pct / 100)` (defaulting `write_down_pct` to `0` when absent), rounded half-up to 2 decimal places (`$0.01`). The client-visible line MUST display quantity `1`, net effective rate equal to the post-markup, post-write-down amount (e.g., `$79.20` for `EX-0402`), and that same net line amount, with no separate write-down line shown to the client. Expense lines MUST be marked `taxable = true` when expenses are in the configured taxable categories.
- **FR-005**: For hourly projects with a labor-only Bill Max (`bill_max`), system MUST compute remaining labor headroom as `max(0, bill_max.amount − labor_billed_to_date)`. If the exact sum of the printed (2 dp) labor line amounts exceeds remaining headroom, system MUST keep all full labor lines visible and append a single negative, non-taxable Billing Adjustments line (`quantity = 1`, `rate = amount`) labeled as a Bill Max overage equal to `−(sum(printed_labor_line_amounts) − remaining_headroom)`. Reimbursable expenses MUST NOT be subject to the labor Bill Max cap.
- **FR-006**: For fixed-fee projects billed by percent complete, system MUST compute target cumulative fee as `round2(fee × (percent_complete_current / 100))` and incremental progress amount as `target_cumulative_fee − billed_to_date`. `billed_to_date` MUST be non-negative and MUST equal `round2(fee × (percent_complete_billed / 100))`; otherwise drafting MUST fail validation. When the delta is non-zero, system MUST include a non-taxable fixed-fee line for that positive charge or negative credit amount, plus any unbilled expenses in `[start_date, end_date]` using FR-004. The line description MUST call a percent decrease a credit and a percent increase progress billing.
- **FR-007**: System MUST calculate invoice sales tax once on the exact sum of all printed (2 dp) taxable line amounts at the configured tax rate (`tax = round2(sum(printed_taxable_line_amounts) × (tax.rate_pct / 100))`), rounded half-up to 2 decimal places (`$0.01`). Non-taxable lines (labor, fixed-fee progress, and overage adjustments) MUST be excluded from the taxable subtotal and contribute `$0.00` tax.
- **FR-008**: System MUST compute invoice summary amounts strictly from the already-rounded (2 dp) printed line amounts so the printed reconciliation rule always holds:
  - `subtotal` = exact sum of all printed (2 dp) line `amount` values on the draft invoice (including any overage adjustment line; never the rounded sum of unrounded line amounts).
  - `total` = `subtotal + tax` (strictly equal to the sum of client-visible lines plus printed tax).
  - `retainer_applied` = always emitted on every draft and governed strictly by the owning client's `client.retainer_auto_apply` flag (no per-project or per-draft override), treating an omitted `client.retainer_balance` as `$0.00`: when `client.retainer_auto_apply === true`, `client.retainer_balance > 0`, and `total > 0`, equals `min(client.retainer_balance, total)`; when `client.retainer_auto_apply` is `false` or omitted, or `client.retainer_balance <= 0` (including omitted), or `total <= 0`, equals `$0.00` (leaving `subtotal`, `tax`, and `total` identical so `amount_due === total`).
  - `amount_due` = `total − retainer_applied`.
- **FR-009**: Draft invoices MUST be stored in the invoice collection with `status = "draft"` and a sequential invoice identifier (e.g., `INV-1042` following `INV-1041`) so they can later be posted by identifier. If an unposted `draft` invoice already exists for the same project, generating a new draft for that project MUST supersede/replace the existing open draft with a newly assigned sequential identifier (recording the superseded draft identifier in the response) rather than creating duplicate open drafts. Each draft MUST include all client-visible fields required to review and print the invoice: invoice identifier, client identifier, project identifier, invoice date, billing period (`start_date`, `end_date`), currency code, status (`draft`), itemized lines (source reference, line kind, description, quantity, rate, amount, taxable flag), `subtotal`, `tax`, `total`, `retainer_applied`, and `amount_due`.
- **FR-010**: Generating a draft invoice MUST NOT mutate the `billed` status of source time entries or expenses, MUST NOT deduct the client's retainer balance, MUST NOT update `labor_billed_to_date` or `percent_complete_billed`, and MUST NOT create accounting journal entries (all of which occur only when an invoice is posted).
- **FR-011**: System MUST validate draft inputs and return explicit, structured errors when the project does not exist, a referenced employee is missing, `start_date > end_date`, dates are invalid, or required numeric inputs (rates, hours, cost, percentages) are invalid.
- **FR-012**: System MUST handle projects with zero billable activity in the requested date range gracefully by returning a clear empty/no-billable-items response rather than creating a misleading draft invoice; returning no billable items MUST leave any pre-existing open `draft` invoice for that project untouched.
- **FR-013**: System MUST produce accurate drafts for both sample projects in `fixture.json` over `2026-04-01` through `2026-04-14`:
  - `PRJ-A`: 8 labor lines totaling `$1,212.50`, 1 overage adjustment line of `-$612.50`, 3 expense lines totaling `$255.20`, `subtotal = $855.20`, `tax = $21.05`, `total = $876.25`, `retainer_applied = $500.00`, `amount_due = $376.25`.
  - `PRJ-B`: 1 fixed-fee credit line of `-$2,500.00`, `subtotal = -$2,500.00`, `tax = $0.00`, `total = -$2,500.00`, `retainer_applied = $0.00`, `amount_due = -$2,500.00`.
- **FR-014**: System MUST provide a draft-listing operation that returns all currently saved invoices with `status = "draft"` (excluding `posted` and `voided` invoices), ordered deterministically by invoice identifier, dynamically recalculating each draft's lines, Bill Max overage, tax, retainer applied, and totals from live state on read while preserving the draft's invoice identifier and billing period. Each returned summary item MUST contain: `id`, `project_id`, `client_id`, `invoice_date`, `billing_period` (`start_date`, `end_date`), `currency`, `subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`, and `line_count`. Optional filtering by `project_id` MAY be supplied.
- **FR-015**: System MUST provide a single-draft review lookup by invoice identifier that dynamically recalculates and returns the complete saved `draft` invoice (including all itemized lines and reconciled totals) against live state so the specialist always reviews current figures before selecting it to post, without mutating underlying unbilled entries or balances. It MUST return a clear structured error when the identifier does not exist or is not in `draft` status.

### Key Entities *(include if feature involves data)*

- **Client**: The billed organization; owns an optional currency-denominated `retainer_balance` (defaulting to `$0.00` when omitted) and the sole `retainer_auto_apply` flag governing automatic retainer application across all of the client's projects.
- **Project**: An engagement belonging to a Client with a `contract_type` (`hourly` or `fixed_fee`). Hourly projects may define a labor-only `bill_max` and track `labor_billed_to_date`. Fixed-fee projects define a total `fee`, `percent_complete_billed`, `billed_to_date`, and `percent_complete_current`.
- **Employee**: A staff member with a standard `bill_rate` used to price time entries.
- **Time Entry**: An unbilled or billed work record tied to a Project and Employee, with a `date`, `hours`, `description`, `status`, and optional `write_down_pct`.
- **Expense**: An unbilled or billed reimbursable cost tied to a Project, with a `date`, `category`, `cost`, `markup_pct`, `status`, and optional `write_down_pct`.
- **Tax Configuration**: Defines the jurisdiction `rate_pct` and which line kinds (`applies_to`) are taxable.
- **Draft Invoice**: A non-posted billing preview for a single Project and date range containing itemized **Invoice Lines** (labor, expense, fixed-fee progress/credit, or overage adjustment) and reconciled financial totals (`subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `100%` of generated draft invoices satisfy the printed reconciliation invariants: `subtotal == sum(printed line amounts)`, `total == subtotal + tax`, and `amount_due == total − retainer_applied`, verified to the exact cent (`$0.01`).
- **SC-002**: Drafting `PRJ-A` and `PRJ-B` for `2026-04-01` through `2026-04-14` against the reference dataset reproduces every expected line amount, overage adjustment (`-$612.50`), tax (`$21.05` on `PRJ-A`, `$0.00` on `PRJ-B`), retainer application (`$500.00` on `PRJ-A`, `$0.00` on `PRJ-B`), and amount due (`$376.25` on `PRJ-A`, `-$2,500.00` on `PRJ-B`) with `0` penny discrepancies.
- **SC-003**: `100%` of draft generation runs leave underlying billable records (`unbilled` status), project billed-to-date balances, and client retainer balances untouched prior to posting.
- **SC-004**: `99%` of draft invoice requests for typical project billing periods (and stress-sized periods up to 1,000 entries) complete in under `200` milliseconds.
- **SC-005**: `100%` of defined edge cases (invalid dates, missing project, zero billable activity, 100% write-down, full/partial/zero retainer, cap already exhausted, and downward percent-complete credit) produce deterministic, documented outcomes.

## Assumptions

- Canonical business assumptions are maintained in `ASSUMPTIONS.md` and project rules in `.specify/memory/constitution.md` (v2.0.0) and `fixture.json` (`rules`).
- **Rounding**: Monetary values round half-up to 2 decimal places (`$0.01`); fractional hours are preserved at full precision during multiplication and only the resulting line currency amount is rounded.
- **Write-down pecking order**: For expenses, markup applies to raw cost first, write-down applies to the marked-up billable amount, and sales tax applies to the post-write-down line amount. For labor, write-down applies to `hours × bill_rate` and labor is non-taxable.
- **Tax calculation granularity**: Sales tax is computed once on the sum of printed (2 dp) taxable line amounts and rounded half-up to 2 decimal places (`round2(taxable_subtotal × tax.rate_pct / 100)`), matching `INV-1041` (`$55.00 × 8.25% = $4.54`) and `PRJ-A` April expenses (`$255.20 × 8.25% = $21.054 → $21.05`), and ensuring clients can directly verify the single printed `tax` figure from the taxable lines they see.
- **Bill Max presentation**: Full labor lines remain visible on the draft and the excess above remaining labor headroom appears as a separate negative Billing Adjustments overage line (`4900` upon posting).
- **Fixed-fee progress date**: For `fixed_fee` projects, `percent_complete_current` on the project record is authoritative for the draft request (for `PRJ-B`, updated `2026-04-13` by the PM and effective as of `2026-04-14`).
- **Single currency**: All amounts on a draft use the configured workspace currency (`USD` in `fixture.json`); currency conversion is out of scope.
- **Draft vs Post boundary**: Posting invoices, generating balanced journal entries, consuming retainers, voiding `INV-1041`, and closing accounting periods are specified in separate modular feature specs so each lifecycle capability remains small and independently testable.
