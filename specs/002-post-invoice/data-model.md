# Data Model: Post an Invoice (`002-post-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)  
**Builds On**: `specs/001-draft-invoice/data-model.md`

All entities remain strictly in memory (`InMemoryInvoicingStore`, Constitution Principle I) and JSON-serializable (`src/domain/types.ts`). All monetary values use 2-decimal-place numbers (`$0.01` quantum) computed via exact `bigint` integer-cent (`Cents`) arithmetic (`src/lib/money.ts`).

---

## 1. Ledger & Accounting Entities

### `JournalLine`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `account` | `string` | Non-empty account number that MUST exist in `chart_of_accounts` (e.g., `"1200"`, `"2100"`, `"2200"`, `"2300"`, `"4000"`, `"4100"`, `"4900"`). |
| `debit` | `number` | Non-negative 2 dp amount (`>= 0`). Exactly one of `debit` or `credit` MUST be `> 0`; the other MUST be `0`. |
| `credit` | `number` | Non-negative 2 dp amount (`>= 0`). Exactly one of `debit` or `credit` MUST be `> 0`; the other MUST be `0`. |

### `JournalEntry`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique identifier within the workspace ledger. Generated deterministically as `JE-<invoice_suffix>-1` (primary invoice posting) and `JE-<invoice_suffix>-2` (retainer application when `retainer_applied > 0`), matching `INV-1041` → `JE-1041-1`, `JE-1041-2`. |
| `date` | `IsoDate` (`YYYY-MM-DD`) | Valid calendar date equal to the resolved posting date (`posting_date ?? draft.invoice_date`), guaranteed to fall inside an `"open"` accounting period. |
| `source` | `string` | Originating invoice identifier (e.g., `"INV-1042"`). |
| `memo` | `string` | Human-readable accounting description (`"Post invoice <id>"` or `"Apply retainer to <id>"`). |
| `lines` | `JournalLine[]` | Non-empty array of `>= 2` lines ordered deterministically (debits then credits in canonical account order) whose `sum(cents(debit)) === sum(cents(credit))`. |

### `WorkspaceData` (Updated Typed Property)
- `journal_entries?: JournalEntry[]` (upgraded from `unknown[]` in `001-draft-invoice` to strongly typed `JournalEntry[]`; when `chart_of_accounts` is also provided, every seeded `JournalLine.account` MUST exist in `chart_of_accounts`).
- `accounting_periods?: AccountingPeriod[]` (validated at load when present; defaults to `[]` if omitted for backward compatibility with `001` fixtures).
- `chart_of_accounts?: Account[]` (validated at load when present; defaults to `[]` if omitted for backward compatibility with `001` fixtures).

---

## 2. Service Request & Response DTOs

### `PostInvoiceRequest`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `invoice_id` | `string` | Required non-empty ID of an existing invoice with `status === "draft"`. |
| `posting_date` | `IsoDate` (optional) | Optional `YYYY-MM-DD` posting date override; defaults to `draft.invoice_date`. Must fall within an `"open"` accounting period. |

### `PostInvoiceResponse`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `invoice` | `Invoice` | Finalized, frozen invoice with `status: "posted"` and `invoice_date: resolved_posting_date`. |
| `journal_entries` | `JournalEntry[]` | Newly generated balanced journal entries (`0`, `1`, or `2` entries) committed to the ledger. |

### `GetInvoiceRequest` / `GetInvoiceResponse`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `invoice_id` | `string` | Required non-empty ID of any invoice (`draft`, `posted`, or `voided`). |
| `invoice` | `Invoice` | Returned invoice record. For `posted` or `voided` invoices, returns the frozen stored snapshot unchanged. For `draft` invoices, dynamically recalculates against live store state (identical to `getDraft`) so `getInvoice` and `getDraft` never disagree. |

### `ListJournalEntriesRequest` / `ListJournalEntriesResponse`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `source` | `string` (optional) | Optional filter matching `JournalEntry.source` (e.g., `"INV-1042"`). |
| `journal_entries` | `JournalEntry[]` | Matching ledger entries in deterministic insertion/ledger order. |

### `PostInvoiceCommitPayload` (Store Atomic Commit DTO)
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `postedInvoice` | `Invoice` | Finalized invoice with `status: "posted"`. |
| `journalEntries` | `JournalEntry[]` | Balanced journal entries to append atomically. |
| `billedTimeEntryIds` | `string[]` | Source `TimeEntry.id`s to transition from `"unbilled"` to `"billed"` with `invoice_id`. |
| `billedExpenseIds` | `string[]` | Source `Expense.id`s to transition from `"unbilled"` to `"billed"` with `invoice_id`. |
| `clientId` | `string` | Owning client ID whose `retainer_balance` is updated. |
| `newClientRetainerBalance` | `number` | Updated non-negative 2 dp `retainer_balance` (`old − retainer_applied`). |
| `hourlyProjectUpdate` | `{ projectId: string; newLaborBilledToDate: number; historyEntry?: BilledHistoryEntry }` (optional) | Present when posting an `hourly` project invoice; updates `labor_billed_to_date` by net labor (`labor + overage`) and appends `billed_history` when labor lines were present. |
| `fixedFeeProjectUpdate` | `{ projectId: string; newPercentCompleteBilled: number; newBilledToDate: number }` (optional) | Present when posting a `fixed_fee` project invoice containing a `fixed_fee` line; updates `percent_complete_billed` to `percent_complete_current` and `billed_to_date` to target cumulative fee. |

---

## 3. Chart of Accounts Mapping Table (Primary JE `JE-<suffix>-1`)

| Invoice Component | Account | Account Name | Direction | Omission Rule |
|-------------------|---------|--------------|-----------|---------------|
| `invoice.total > 0` | `1200` | Accounts Receivable | Debit `total` | Omitted if `total <= 0` |
| `invoice.total < 0` | `2300` | Unapplied Client Credits | Credit `\|total\|` | Omitted if `total >= 0` |
| `sum(labor + fixed_fee)` | `4000` | Fee Revenue - Labor | Credit if `> 0`; Debit if `< 0` | Omitted if `== 0` |
| `sum(overage_adjustment)` | `4900` | Billing Adjustments | Debit `\|sum\|` if `< 0`; Credit if `> 0` | Omitted if `== 0` |
| `sum(expense)` | `4100` | Reimbursable Expense Revenue | Credit if `> 0`; Debit if `< 0` | Omitted if `== 0` |
| `invoice.tax` | `2100` | Sales Tax Payable | Credit `tax` if `> 0` | Omitted if `== 0` |

### Retainer JE (`JE-<suffix>-2`, emitted strictly when `invoice.retainer_applied > 0`)

| Component | Account | Account Name | Direction |
|-----------|---------|--------------|-----------|
| `invoice.retainer_applied` | `2200` | Client Retainers | Debit `retainer_applied` |
| `invoice.retainer_applied` | `1200` | Accounts Receivable | Credit `retainer_applied` |

---

## 4. State Transitions & Reconciliation Invariants

### Lifecycle Transitions on `postInvoice`
1. **Invoice**: `status: "draft"` → `status: "posted"` (frozen; excluded from `listDrafts` / `getDraft`; cannot be posted again).
2. **Time Entries**: each referenced `TimeEntry` transitions `"unbilled"` → `"billed"` and sets `invoice_id = invoice.id`.
3. **Expenses**: each referenced `Expense` transitions `"unbilled"` → `"billed"` and sets `invoice_id = invoice.id`.
4. **Hourly Project**: `labor_billed_to_date += net_labor` (`sum(labor) + sum(overage_adjustment)`); appends `{ invoice_id, labor: net_labor }` to `billed_history` if labor lines were present.
5. **Fixed-Fee Project**: if a `fixed_fee` line was posted, `percent_complete_billed = percent_complete_current` and `billed_to_date += fixed_fee_amount`.
6. **Client**: `retainer_balance -= retainer_applied` (always `>= 0`).
7. **Journal Ledger**: appends `0`, `1`, or `2` balanced `JournalEntry` records.

### Cross-Ledger Reconciliation Invariants (Verified in Exact `Cents`)
For every posted invoice `I` and its generated journal entries `JEs`:
1. **Entry Balance**: For every `je ∈ JEs`, `sum(cents(l.debit)) === sum(cents(l.credit))`.
2. **Workspace Trial Balance**: Across all `je` in the workspace ledger, `sum(cents(l.debit)) === sum(cents(l.credit))`.
3. **Invoice Math**: `cents(I.subtotal) === sum(cents(line.amount))`, `cents(I.total) === cents(I.subtotal) + cents(I.tax)`, `cents(I.amount_due) === cents(I.total) - cents(I.retainer_applied)`.
4. **Revenue & Adjustments**:
   - `netCredit("4000", JEs) === sum(cents(labor & fixed_fee lines))`
   - `netDebit("4900", JEs) === -sum(cents(overage_adjustment lines))`
   - `netCredit("4000", JEs) - netDebit("4900", JEs) === Δ(project.labor_billed_to_date or project.billed_to_date)`
5. **Expenses & Tax**:
   - `netCredit("4100", JEs) === sum(cents(expense lines))`
   - `netCredit("2100", JEs) === cents(I.tax)`
6. **Retainers**:
   - `netDebit("2200", JEs) === cents(I.retainer_applied) === Δ(-client.retainer_balance)`
7. **Receivables & Client Credits**:
   - If `cents(I.total) > 0`: `netDebit("1200", JEs) === cents(I.amount_due)` and `netCredit("2300", JEs) === 0n`.
   - If `cents(I.total) < 0`: `netCredit("2300", JEs) === -cents(I.amount_due)` and `netDebit("1200", JEs) === 0n`.
   - If `cents(I.total) === 0`: `netDebit("1200", JEs) === 0n` and `netCredit("2300", JEs) === 0n`.
