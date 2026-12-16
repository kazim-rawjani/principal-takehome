# Data Model: Draft Project Invoice (`001-draft-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)

All entities are JSON-serializable TypeScript types held strictly in memory (`InMemoryInvoicingStore`). Monetary fields in external JSON payloads use 2-decimal-place numbers (`$0.01` quantum) derived from exact integer-cent (`bigint`) calculations inside the engine.

---

## 1. Seed / Workspace Entities (Loaded from `fixture.json`)

### `WorkspaceData` (Root JSON Container)
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `meta` | `WorkspaceMeta` | Required workspace metadata (`today`, `currency`). |
| `accounting_periods` | `AccountingPeriod[]` | Period records (`open` / `closed`). |
| `chart_of_accounts` | `Account[]` | Chart of accounts definitions. |
| `tax` | `TaxConfig` | Tax rate and taxable categories. |
| `client` | `Client` (optional when `clients` supplied) | Fixture-native single-client property (used in root `fixture.json`). At least one of `client` or non-empty `clients` MUST be present. |
| `clients` | `Client[]` (optional) | Optional multi-client array for scenario fixtures (merged with `client` if both are present). Identical `Client.id` records are deduplicated. Conflicting name, `retainer_balance`, or `retainer_auto_apply` values for the same id are rejected. |
| `employees` | `Employee[]` | Staff billing rate directory. |
| `projects` | `Project[]` | Hourly and fixed-fee project contracts. |
| `time_entries` | `TimeEntry[]` | Billed and unbilled time entries. |
| `expenses` | `Expense[]` | Billed and unbilled expenses. |
| `invoices` | `Invoice[]` | Pre-existing posted/voided/draft invoices (`INV-1041` in fixture). |
| `journal_entries` | `unknown[]` (optional) | Preserved for downstream posting/voiding specs (`002+`). |
| `rules` | `string[]` (optional) | Binding fixture business rules. |

### `WorkspaceMeta`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `today` | `IsoDate` (`YYYY-MM-DD`) | Default business date when `invoice_date` is omitted (e.g., `"2026-04-14"`). |
| `currency` | `string` | ISO-style configurable currency label (e.g., `"USD"`). No FX conversion. |

### `AccountingPeriod`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `period` | `string` | Period identifier (e.g., `"2026-04"`). |
| `start` | `IsoDate` | Inclusive period start date. |
| `end` | `IsoDate` | Inclusive period end date. |
| `status` | `"open" \| "closed"` | Preserved in workspace state for future posting/period features. |

### `Account` (Chart of Accounts)
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `number` | `string` | Account code (e.g., `"1200"`, `"4000"`, `"4100"`, `"4900"`). |
| `name` | `string` | Human-readable account title. |
| `type` | `"asset" \| "liability" \| "revenue" \| "contra_revenue" \| "expense"` | Account classification. |

### `TaxConfig`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `rate_pct` | `number` | Non-negative percentage (e.g., `8.25`). Parsed into exact decimal for math. |
| `applies_to` | `Array<"labor" \| "expense">` | Line kinds subject to sales tax (`["expense"]` in fixture). |
| `note` | `string` (optional) | Jurisdiction documentation note. |

### `Client`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique client identifier (`"CL-100"`). |
| `name` | `string` | Client display name. |
| `retainer_balance` | `number` (optional) | Non-negative 2 dp amount (`500.00`). Defaults to `0` when omitted. Never mutated by drafting. |
| `retainer_auto_apply` | `boolean` | Sole governing flag for automatic retainer application across all of this client's projects. Defaults to `false` if omitted. |

### `Employee`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique employee identifier (`"EMP-1"`, `"EMP-2"`). |
| `name` | `string` | Employee name. |
| `bill_rate` | `number` | Non-negative hourly billing rate (`150.00`, `125.00`). |

### `Project` (Discriminated Union on `contract_type`)

#### `HourlyProject`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique project identifier (`"PRJ-A"`). |
| `name` | `string` | Project display name. |
| `client_id` | `string` | Foreign key to `Client.id`. |
| `contract_type` | `"hourly"` | Discriminator. |
| `bill_max` | `{ amount: number; applies_to: "labor" }` (optional) | Labor-only NTE cap (`10000.00`). Expenses are excluded. |
| `labor_billed_to_date` | `number` | Cumulative labor already billed (`9400.00`). Non-negative. Never mutated by drafting. |
| `billed_history` | `Array<BilledHistoryEntry>` (optional) | Historical labor billing references. |

#### `FixedFeeProject`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique project identifier (`"PRJ-B"`). |
| `name` | `string` | Project display name. |
| `client_id` | `string` | Foreign key to `Client.id`. |
| `contract_type` | `"fixed_fee"` | Discriminator. |
| `fee` | `number` | Total contract fee (`50000.00`). Non-negative. |
| `percent_complete_billed` | `number` | Previously billed percentage (`60`). Range `[0, 100]`. |
| `billed_to_date` | `number` | Cumulative fixed fee previously billed (`30000.00`). Non-negative. Must equal `round2(fee × percent_complete_billed / 100)`. Never mutated by drafting. |
| `percent_complete_current` | `number` | Current authoritative percent complete (`55`). Range `[0, 100]`. |
| `percent_complete_set_by` | `string` (optional) | Audit note (`"PM, 2026-04-13"`). |

### `TimeEntry`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique entry ID (`"TE-0401"`). Duplicate ids are rejected. `project_id` and `employee_id` are required non-empty strings. |
| `date` | `IsoDate` | Work date; filtered inclusively against `[start_date, end_date]`. |
| `project_id` | `string` | Owning project ID. |
| `employee_id` | `string` | Must resolve to an existing `Employee`. |
| `hours` | `number` | Non-negative; full precision preserved during multiplication (`0.333333`). |
| `description` | `string` | Client-visible line description. |
| `status` | `"unbilled" \| "billed"` | Only `"unbilled"` entries are eligible for drafting. |
| `write_down_pct` | `number` (optional) | Range `[0, 100]`; defaults to `0`. |
| `invoice_id` | `string` (optional) | Set only when posted. |

### `Expense`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique expense ID (`"EX-0401"`). Duplicate ids are rejected. |
| `date` | `IsoDate` | Expense date; filtered inclusively against `[start_date, end_date]`. |
| `project_id` | `string` | Owning project ID. |
| `category` | `string` | Required non-empty category label (title-cased for line description, e.g., `"printing"` → `"Printing"`). |
| `cost` | `number` | Non-negative base cost (`80.00`). |
| `markup_pct` | `number` (optional) | Non-negative markup percentage (`10`); defaults to `0`. |
| `write_down_pct` | `number` (optional) | Range `[0, 100]`; defaults to `0`. |
| `status` | `"unbilled" \| "billed"` | Only `"unbilled"` expenses are eligible for drafting. |
| `invoice_id` | `string` (optional) | Set only when posted. |

---

## 2. Draft Invoice & Review Entities

### `BillingPeriod`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `start_date` | `IsoDate` | Inclusive range start. Must be `<= end_date`. |
| `end_date` | `IsoDate` | Inclusive range end. |

### `InvoiceLineKind`
`"labor" | "expense" | "fixed_fee" | "overage_adjustment"`

### `InvoiceLine`
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `source_id` | `string \| null` | `TimeEntry.id`, `Expense.id`, `Project.id` (for fixed-fee progress), or `null` (for Bill Max overage adjustment). |
| `kind` | `InvoiceLineKind` | Determines display and future revenue/contra-revenue account mapping (`4000`, `4100`, `4900`). |
| `description` | `string` | Client-visible description (e.g., `"Bill Max overage adjustment"` for NTE cap). |
| `quantity` | `number` | Source hours for labor; `1` for expense, fixed-fee, and overage adjustment. |
| `rate` | `number` | Net effective 2 dp rate (`round2(bill_rate × (1 − wd/100))` for labor; equals `amount` for expense, fixed-fee, and overage). |
| `amount` | `number` | Printed 2 dp line total (`$0.01` quantum). Negative for overage adjustments and fixed-fee credits. |
| `taxable` | `boolean` | `true` for expense lines when `"expense"` is in `tax.applies_to`; `false` for labor, fixed-fee, and overage adjustment. |

### `Invoice` (Draft / Posted / Voided)
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Unique sequential ID (`"INV-1042"`, `"INV-1043"`, ...), form `INV-<digits>`. Allocated with bigint so ids above `2^53` stay unique. |
| `client_id` | `string` | Owning client ID (`"CL-100"`). |
| `project_id` | `string` | Owning project ID (`"PRJ-A"`, `"PRJ-B"`). |
| `invoice_date` | `IsoDate` | Draft invoice date (defaults to `meta.today`). |
| `billing_period` | `BillingPeriod` (optional on posted or voided fixture invoices; required on drafts) | Preserved so live recalculation on read uses the exact original range. A draft without a valid period is rejected at load and is not returned by `getDraft` or `listDrafts`. |
| `currency` | `string` | Workspace currency (`"USD"`). |
| `status` | `"draft" \| "posted" \| "voided"` | Feature `001` creates and queries `"draft"` invoices only. |
| `lines` | `InvoiceLine[]` | Deterministic order: labor (by date, id), overage adjustment (if any), fixed-fee (if any), expenses (by date, id). |
| `subtotal` | `number` | Exact sum of printed 2 dp `lines[i].amount`. |
| `tax` | `number` | `round2(sum(printed taxable line amounts) × tax.rate_pct / 100)`. |
| `total` | `number` | Exact `subtotal + tax`. |
| `retainer_applied` | `number` | `client.retainer_auto_apply && retainer_balance > 0 && total > 0 ? min(retainer_balance, total) : 0`. |
| `amount_due` | `number` | Exact `total − retainer_applied`. |
| `payments` | `unknown[]` | Empty array `[]` for MVP (matches `fixture.json`). |

### `DraftInvoiceSummary` (Returned by `listDrafts`)
| Field | Type | Validation / Notes |
|-------|------|--------------------|
| `id` | `string` | Saved draft invoice ID. |
| `project_id` | `string` | Project ID. |
| `client_id` | `string` | Client ID. |
| `invoice_date` | `IsoDate` | Draft invoice date. |
| `billing_period` | `BillingPeriod` | Draft's `[start_date, end_date]`. |
| `currency` | `string` | Currency code. |
| `subtotal` | `number` | Live-recalculated subtotal. |
| `tax` | `number` | Live-recalculated tax. |
| `total` | `number` | Live-recalculated total. |
| `retainer_applied` | `number` | Live-recalculated retainer applied. |
| `amount_due` | `number` | Live-recalculated amount due. |
| `line_count` | `number` | Number of recalculated client-visible lines (`0` if live state became empty). |

---

## 3. State Transitions & Invariants

1. **Draft Lifecycle (Feature `001` scope)**:
   - `none` → `draft` via `draftInvoice(req)` when at least one billable item exists.
   - `draft` (for `project_id`) → replaced by new `draft` when `draftInvoice` is invoked again for the same `project_id` (at most one active `draft` per project).
   - `draft` → read via `listDrafts` / `getDraft` triggers pure live recalculation without modifying `TimeEntry.status`, `Expense.status`, `Client.retainer_balance`, `Project.labor_billed_to_date`, or `Project.billed_to_date`.
   - `draft` → `posted` and `posted` → `voided` belong to downstream specs (`002-post-invoice`, `003-void-invoice`).

2. **Reconciliation Invariants (Enforced on every produced/recalculated draft)**:
   - `cents(subtotal) === sum(cents(line.amount))`
   - `cents(total) === cents(subtotal) + cents(tax)`
   - `cents(amount_due) === cents(total) - cents(retainer_applied)`
   - `0 <= cents(retainer_applied) <= max(0, cents(total))`
   - If `client.retainer_auto_apply !== true` or `cents(total) <= 0`, then `cents(retainer_applied) === 0`.
