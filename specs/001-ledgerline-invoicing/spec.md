# Feature Specification: Ledgerline invoicing engine

**Feature Branch**: `001-ledgerline-invoicing`

**Created**: 2026-12-15

**Status**: Implemented after clarify round 1

**Input**: `PROMPTS.md`, `README.md`, and `fixture.json`. The alignment review is `alignment-review.md`. Modular specs are in `modules/`.

## Decisions from clarify

The user answered the five blocking questions on 2026-12-15 and asked that `PROMPTS.md` be recorded as assumptions. Those decisions are ACC-1 through DEC-6 in `ASSUMPTIONS.md`. Mechanics that were still unstated are M-1 through M-18 in the same file. `plan.md` is the technical plan. `tasks.md` is the completed task list.

Resolved behavior:

- Both the README draft/post/void flow and the run-up-to-date plus month-close flow are in scope.
- Journals are created on post and on payment.
- Void of `INV-1041` posts reversing entries in the open period and leaves the March journals in place.
- The PRJ-B decrease is a credit memo, not an invoice line.
- Usage is shown at full amount with a separate adjustment line. Labor above the bill max is an overage line. The percent-complete shortfall is the credit.

## User Scenarios & Testing

Stories below include only behavior that at least one source states. Each acceptance scenario that would require an unstated formula is marked `NEEDS CLARIFICATION` instead of given a number.

### User Story 1 - Draft an invoice for a project and a date range (Priority: P1)

A caller produces a draft for one project and a date range. The draft has lines, subtotal, tax, retainer applied, and amount due. The README asks for drafts of PRJ-A and PRJ-B for 2026-04-01 through 2026-04-14. Today in the fixture is 2026-04-14.

**Why this priority**: The README lists this first, and the fixture’s unbilled April activity exists for this draft.

**Independent Test**: Load the fixture, request each project draft for that range, and compare the printed total with the sum of visible lines plus tax.

**Acceptance Scenarios**:

1. **Given** the fixture, **When** a draft is requested for PRJ-A for 2026-04-01 through 2026-04-14, **Then** the draft includes the unbilled time entries and expenses in that range, labor is not taxable, expenses are taxable at 8.25%, expenses carry their markup, and the printed total equals the visible lines plus tax.
2. **Given** the fixture, **When** a draft is requested for PRJ-B for the same range, **Then** the draft follows fixed-fee percent-complete billing. **NEEDS CLARIFICATION**: `percent_complete_current` is 55 and `percent_complete_billed` is 60. No source says what document or amount a decrease produces.
3. **Given** PRJ-A labor already billed of 9400.00 against a labor bill max of 10000.00, **When** April labor is drafted, **Then** **NEEDS CLARIFICATION**: no source says how the client sees the amount above the remaining cap, or how write-down percentages change that amount.

---

### User Story 2 - Post an invoice to the ledger (Priority: P1)

Posting an invoice produces balanced journal entries against the fixture chart of accounts. `INV-1041` is the worked example: it is already posted, its `payments` array is empty, and it has two journals dated 2026-03-18.

**Why this priority**: The README requires posting, and the fixture shows the only balanced example.

**Independent Test**: Post a draft whose lines, tax, and retainer match a known total, and check that every journal balances and uses account numbers from the chart.

**Acceptance Scenarios**:

1. **Given** a draft whose printed total, tax, and retainer application are known, **When** it is posted, **Then** the journals balance (debits equal credits) and use chart accounts.
2. **Given** `INV-1041` as stored, **When** its journals are read, **Then** `JE-1041-1` debits 1200 for 1059.54 and credits 4000 for 1000.00, 4100 for 55.00, and 2100 for 4.54, and `JE-1041-2` debits 2200 for 200.00 and credits 1200 for 200.00.
3. **Given** `PROMPTS.md` item 3, **When** a payment arrives, **Then** **NEEDS CLARIFICATION**: that item says a payment creates journal entries, and also says journals are created when posting is selected. The fixture’s posted invoice has no payments.

---

### User Story 3 - Void INV-1041 (Priority: P1)

Void the March invoice so everything it did is undone. March is a closed period. The fixture forbids posting into a closed period.

**Why this priority**: The README makes this a required outcome, and it collides with the closed-period rule.

**Independent Test**: After void, no remaining effect of `INV-1041` is left unreversed or unexplained, and no new posting lands in 2026-03.

**Acceptance Scenarios**:

1. **Given** `INV-1041` posted on 2026-03-18, **When** it is voided, **Then** every effect it had is undone. Effects visible in the fixture are: invoice status `posted`; time entries `TE-0301` and `TE-0302` and expense `EX-0301` marked billed and linked to it; project labor history of 1000.00 on that invoice; retainer applied of 200.00; journals `JE-1041-1` and `JE-1041-2`.
2. **Given** period 2026-03 is closed, **When** the void is recorded, **Then** **NEEDS CLARIFICATION**: the sources do not say whether the undo is a reversal in an open period, a deletion, or a posting into March.

---

### User Story 4 - Run the engine up to a date and close a month (Priority: P2)

`PROMPTS.md` describes a second way to drive the engine. This story is not in the README’s “what to build” list.

**Why this priority**: It is an explicit instruction in `PROMPTS.md`, and it conflicts with stories 1–3 until the lifecycle question is answered.

**Independent Test**: Cannot be written until the trigger model is chosen. A test written now would lock in one of the conflicting sources.

**Acceptance Scenarios**:

1. **Given** project details, **When** the engine initializes a contract, **Then** **NEEDS CLARIFICATION**: `PROMPTS.md` item 3 says the engine accepts project details to initialize a contract and later accepts usage. The README and fixture already contain both projects and their history.
2. **Given** usage arriving over time, **When** the day changes, **Then** **NEEDS CLARIFICATION**: item 3 says the system creates the invoice to be billed. The README says a caller drafts a project and a date range.
3. **Given** a run-up-to date, **When** the engine is run, **Then** **NEEDS CLARIFICATION**: item 13 says that date is an input so invoices and journals can be generated. It does not say this replaces the project-and-range draft.
4. **Given** a configurable period close that defaults to the 1st of the next month, **When** the closing day is reached and the close option is selected, **Then** the period closes. The fixture starts with 2026-03 closed and 2026-04 open. Whether a run-up-to date closes a period by itself is **NEEDS CLARIFICATION**.

---

### Edge Cases

- What does the client see when labor exceeds the bill max, and when a time entry or expense has `write_down_pct`? **NEEDS CLARIFICATION**
- What is drafted when percent complete falls below the percent already billed? **NEEDS CLARIFICATION**
- Which draft receives the retainer when two drafts share one auto-apply balance? **NEEDS CLARIFICATION**
- Is `client.retainer_balance` of 500.00 the balance after `INV-1041` applied 200.00? **NEEDS CLARIFICATION**
- How are 0.333333 hours and a tax of 4.5375 rounded on any invoice other than the stored `INV-1041`? **NEEDS CLARIFICATION**
- What uses accounts `2300`, `4900`, and `6100`? They are on the chart and unused by `INV-1041`. **NEEDS CLARIFICATION**
- Can unbilled time or expenses be corrected before drafting? `PROMPTS.md` item 6 says entered data is not corrected except by void. **NEEDS CLARIFICATION** for unbilled rows, which are not invoices.

## Requirements

### Functional Requirements

- **FR-001**: The engine MUST load the fixture’s client, projects, employees, time entries, expenses, retainer, chart of accounts, tax, invoices, journals, and accounting periods.
- **FR-002**: A draft MUST expose lines, subtotal, tax, retainer applied, and amount due.
- **FR-003**: The printed invoice total MUST equal the sum of the lines the client sees, plus tax.
- **FR-004**: Labor MUST NOT be taxable. Expenses MUST be taxable at the fixture rate of 8.25%.
- **FR-005**: Expenses MUST carry the markup on the expense record. **NEEDS CLARIFICATION**: the order of markup and write-down is not stated.
- **FR-006**: PRJ-A MUST be hourly. Its bill max of 10000.00 applies to labor only. Expenses bill outside that cap. **NEEDS CLARIFICATION**: presentation of labor above the cap.
- **FR-007**: PRJ-B MUST be a fixed fee of 50000.00 billed by percent complete. **NEEDS CLARIFICATION**: billing when current percent is below billed percent.
- **FR-008**: When `retainer_auto_apply` is true, the retainer MUST be applied to invoices automatically. **NEEDS CLARIFICATION**: order across two drafts, and whether application can be partial.
- **FR-009**: Posting MUST produce balanced journal entries using the chart of accounts. **NEEDS CLARIFICATION**: whether payment is a second journal trigger.
- **FR-010**: The engine MUST void `INV-1041` so everything it did is undone, and MUST NOT post into a closed period. **NEEDS CLARIFICATION**: the void mechanism.
- **FR-011**: The engine MUST record one currency and MUST NOT convert currencies. The fixture currency is USD. **NEEDS CLARIFICATION**: what “configurable” changes (engine, client, or invoice).
- **FR-012**: Accounting period close MUST default to the 1st of the next month and MUST be configurable. **NEEDS CLARIFICATION**: whether close is only an explicit option.
- **FR-013**: Entered data MUST be treated as correct. The only correction `PROMPTS.md` names is void. **NEEDS CLARIFICATION**: unbilled rows.
- **FR-014**: Restart MUST drop in-memory state. There is no database and no UI.
- **FR-015**: Client-data input MUST complete in under 200 ms at p99. **NEEDS CLARIFICATION**: `PROMPTS.md` calls these API calls. The README says no API is needed.
- **FR-016**: Tests MUST be TypeScript unit tests plus a scenario pool in the shape of `fixture.json`.

### Key Entities

- **Client**: Harbor & Pine Architects, `CL-100`, retainer balance, auto-apply flag.
- **Project**: `PRJ-A` hourly with labor bill max and billed-to-date history; `PRJ-B` fixed fee with billed percent, current percent, and billed-to-date.
- **Time entry / Expense**: dated usage, project, status, optional write-down, and for expenses a markup. Some March rows are billed on `INV-1041`.
- **Invoice**: lines the client sees, subtotal, tax, total, retainer applied, amount due, payments, status.
- **Journal entry**: date, source, memo, debit and credit lines to chart accounts. Debits equal credits.
- **Accounting period**: month, start, end, open or closed.
- **Chart account**: number, name, and type. Types present: asset, liability, revenue, contra_revenue, expense.

## Success Criteria

### Measurable Outcomes

- **SC-001**: For every drafted or posted invoice, the printed total equals the sum of visible lines plus tax, to the cent. The cent-rounding rule is **NEEDS CLARIFICATION**, so this criterion is not yet testable for new invoices.
- **SC-002**: Every journal balances, and no journal date falls in a closed period. Void’s compliance depends on the unresolved void mechanism.
- **SC-003**: Scenario tests cover PRJ-A, PRJ-B, retainer application, tax, and void of `INV-1041` once the clarifications above are answered.
- **SC-004**: In-memory client-data input meets p99 under 200 ms once “API call” is defined.
- **SC-005**: A restart leaves no client, project, invoice, or journal state.

## Assumptions

None. See `ASSUMPTIONS.md`. Do not add assumptions to this spec. Write user answers into the `NEEDS CLARIFICATION` lines.

## Clarify queue

Round 1 is answered. See "Decisions from clarify" above. Later `NEEDS CLARIFICATION` markers in the original stories are superseded by those decisions and by `ASSUMPTIONS.md`. They are left in the stories so the original gaps stay visible.

Queued items that were not asked as questions were closed as M-1 through M-18 instead of being invented without a record: retainer order and the $500.00 balance, rounding, write-down before the cap, accounts `2300`, `4900`, and `6100`, currency scope, close only by explicit call, in-process API, and no in-place correction of unbilled rows.
