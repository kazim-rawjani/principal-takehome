# Interface Contracts: Post an Invoice (`002-post-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)  
**Builds On**: `specs/001-draft-invoice/contracts/draft-invoice-service.contract.md`

All service methods remain transport-agnostic, synchronous TypeScript methods returning JSON-serializable `ServiceResult<T>` envelopes so the core can be embedded in a future host platform or wrapped behind a public API without rewriting domain logic (`ASSUMPTIONS.md` A23).

---

## 1. Error Codes (Additions to `EngineErrorCode`)

Extends `src/domain/errors.ts` without breaking any existing codes:

```ts
export type EngineErrorCode =
  // Existing (001-draft-invoice)
  | "INVALID_INPUT"
  | "INVALID_DATE"
  | "INVALID_DATE_RANGE"
  | "PROJECT_NOT_FOUND"
  | "CLIENT_NOT_FOUND"
  | "EMPLOYEE_NOT_FOUND"
  | "DRAFT_NOT_FOUND"
  | "INVOICE_NOT_DRAFT"
  | "INVALID_WORKSPACE_DATA"
  // Added (002-post-invoice)
  | "INVOICE_NOT_FOUND"
  | "ACCOUNTING_PERIOD_CLOSED"
  | "ACCOUNTING_PERIOD_NOT_FOUND"
  | "ACCOUNT_NOT_FOUND"
  | "EMPTY_DRAFT"
  | "JOURNAL_ENTRY_CONFLICT";
```

---

## 2. Service Interface (`PostInvoiceService` / `InvoicingEngine`)

### 2.1 `postInvoice(request: PostInvoiceRequest): ServiceResult<PostInvoiceResponse>`

Validates posting eligibility and open accounting period, recalculates the target `draft` invoice against live store state, builds balanced double-entry journal entries against `chart_of_accounts`, and atomically commits the `posted` invoice, journal entries, billed source entries, project billed totals, and updated client retainer balance.

**Request JSON**:
```json
{
  "invoice_id": "INV-1042",
  "posting_date": "2026-04-14"
}
```
- `invoice_id` (required, non-empty string)
- `posting_date` (optional, `YYYY-MM-DD`; defaults to `draft.invoice_date`)

**Success Response JSON — Hourly with Bill Max & Retainer (`PRJ-A`, `INV-1042`)**:
```json
{
  "ok": true,
  "data": {
    "invoice": {
      "id": "INV-1042",
      "client_id": "CL-100",
      "project_id": "PRJ-A",
      "invoice_date": "2026-04-14",
      "billing_period": { "start_date": "2026-04-01", "end_date": "2026-04-14" },
      "currency": "USD",
      "status": "posted",
      "lines": [ /* 8 labor + 1 overage_adjustment + 3 expense lines */ ],
      "subtotal": 855.20,
      "tax": 21.05,
      "total": 876.25,
      "retainer_applied": 500.00,
      "amount_due": 376.25,
      "payments": []
    },
    "journal_entries": [
      {
        "id": "JE-1042-1",
        "date": "2026-04-14",
        "source": "INV-1042",
        "memo": "Post invoice INV-1042",
        "lines": [
          { "account": "1200", "debit": 876.25, "credit": 0 },
          { "account": "4900", "debit": 612.50, "credit": 0 },
          { "account": "4000", "debit": 0, "credit": 1212.50 },
          { "account": "4100", "debit": 0, "credit": 255.20 },
          { "account": "2100", "debit": 0, "credit": 21.05 }
        ]
      },
      {
        "id": "JE-1042-2",
        "date": "2026-04-14",
        "source": "INV-1042",
        "memo": "Apply retainer to INV-1042",
        "lines": [
          { "account": "2200", "debit": 500.00, "credit": 0 },
          { "account": "1200", "debit": 0, "credit": 500.00 }
        ]
      }
    ]
  }
}
```

**Success Response JSON — Fixed-Fee Downward Revision Credit (`PRJ-B`, `INV-1043`)**:
```json
{
  "ok": true,
  "data": {
    "invoice": {
      "id": "INV-1043",
      "client_id": "CL-100",
      "project_id": "PRJ-B",
      "invoice_date": "2026-04-14",
      "billing_period": { "start_date": "2026-04-01", "end_date": "2026-04-14" },
      "currency": "USD",
      "status": "posted",
      "lines": [
        {
          "source_id": "PRJ-B",
          "kind": "fixed_fee",
          "description": "Fixed-fee credit (55% complete vs 60% billed)",
          "quantity": 1,
          "rate": -2500.00,
          "amount": -2500.00,
          "taxable": false
        }
      ],
      "subtotal": -2500.00,
      "tax": 0,
      "total": -2500.00,
      "retainer_applied": 0,
      "amount_due": -2500.00,
      "payments": []
    },
    "journal_entries": [
      {
        "id": "JE-1043-1",
        "date": "2026-04-14",
        "source": "INV-1043",
        "memo": "Post invoice INV-1043",
        "lines": [
          { "account": "4000", "debit": 2500.00, "credit": 0 },
          { "account": "2300", "debit": 0, "credit": 2500.00 }
        ]
      }
    ]
  }
}
```

**Error Cases (all strictly atomic — zero state mutation)**:
- `INVALID_INPUT`: missing/empty `invoice_id`, malformed request payload, or invalid draft `billing_period`.
- `INVALID_DATE`: malformed or non-existent calendar date in `posting_date`.
- `INVOICE_NOT_FOUND`: no invoice exists with `invoice_id`.
- `INVOICE_NOT_DRAFT`: invoice exists (e.g., `INV-1041` or an already posted invoice) but `status !== "draft"`.
- `ACCOUNTING_PERIOD_CLOSED`: resolved posting date falls in a `"closed"` accounting period (e.g., `2026-03`).
- `ACCOUNTING_PERIOD_NOT_FOUND`: resolved posting date does not fall within any configured accounting period.
- `EMPTY_DRAFT`: live recalculation of the draft yields `0` billable lines.
- `ACCOUNT_NOT_FOUND`: a chart-of-accounts entry required by a generated journal line is missing from `chart_of_accounts`.
- `JOURNAL_ENTRY_CONFLICT`: a generated journal entry ID (`JE-<suffix>-1` or `JE-<suffix>-2`) already exists in the ledger.
- `PROJECT_NOT_FOUND` / `CLIENT_NOT_FOUND` / `EMPLOYEE_NOT_FOUND`: live recalculation encounters a missing referenced entity.

---

### 2.2 `getInvoice(request: GetInvoiceRequest): ServiceResult<GetInvoiceResponse>`

Retrieves any invoice (`draft`, `posted`, or `voided`) by `invoice_id`. Posted and voided invoices return their frozen stored snapshot unchanged regardless of subsequent workspace activity; `draft` invoices dynamically recalculate against live store state (matching `getDraft`) so both lookup methods always agree.

**Request JSON**:
```json
{
  "invoice_id": "INV-1042"
}
```

**Success Response JSON**:
```json
{
  "ok": true,
  "data": {
    "invoice": { "id": "INV-1042", "status": "posted", "..." : "..." }
  }
}
```

**Error Cases**:
- `INVALID_INPUT`: missing/empty `invoice_id`.
- `INVOICE_NOT_FOUND`: no invoice exists with `invoice_id`.

---

### 2.3 `listJournalEntries(request?: ListJournalEntriesRequest): ServiceResult<ListJournalEntriesResponse>`

Lists journal entries in deterministic ledger order, optionally filtered by `source` invoice ID.

**Request JSON** (optional):
```json
{
  "source": "INV-1042"
}
```

**Success Response JSON**:
```json
{
  "ok": true,
  "data": {
    "journal_entries": [
      { "id": "JE-1042-1", "date": "2026-04-14", "source": "INV-1042", "memo": "Post invoice INV-1042", "lines": [ /* ... */ ] },
      { "id": "JE-1042-2", "date": "2026-04-14", "source": "INV-1042", "memo": "Apply retainer to INV-1042", "lines": [ /* ... */ ] }
    ]
  }
}
```

**Error Cases**:
- `INVALID_INPUT`: non-object request or empty/non-string `source` filter when supplied.

---

## 3. Console / Bash CLI Contract Extensions

Extends `src/cli/index.ts` (both single-command invocation and stateful batch `run`):

| Command | Payload | Engine Method |
|---------|---------|---------------|
| `post` | `{ "invoice_id": "INV-1042", "posting_date"?: "2026-04-14" }` | `engine.postInvoice(payload)` |
| `get-invoice` | `{ "invoice_id": "INV-1042" }` | `engine.getInvoice(payload)` |
| `list-journals` | `{ "source"?: "INV-1042" }` | `engine.listJournalEntries(payload)` |

**Example Stateful Session (`run`)**:
```bash
npm run cli -- run --fixture fixture.json --input '[
  {"command":"draft","payload":{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"draft","payload":{"project_id":"PRJ-B","start_date":"2026-04-01","end_date":"2026-04-14"}},
  {"command":"post","payload":{"invoice_id":"INV-1042"}},
  {"command":"post","payload":{"invoice_id":"INV-1043"}},
  {"command":"list-drafts","payload":{}},
  {"command":"get-invoice","payload":{"invoice_id":"INV-1042"}},
  {"command":"list-journals","payload":{}}
]'
```
