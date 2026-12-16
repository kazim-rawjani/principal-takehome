# Interface Contracts: Draft Project Invoice (`001-draft-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)  
**Design Goal**: Transport-agnostic TypeScript service contracts with JSON-serializable inputs and outputs so the core can be embedded in a future host platform or wrapped behind a public API (both out of scope for MVP), plus a thin console/bash CLI adapter.

---

## 1. Common Envelope & Error Contract

Every service method returns a discriminated JSON-serializable result (never throws untyped exceptions for expected domain/validation failures):

```ts
export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: EngineError };

export type EngineErrorCode =
  | "INVALID_INPUT"
  | "INVALID_DATE"
  | "INVALID_DATE_RANGE"
  | "PROJECT_NOT_FOUND"
  | "CLIENT_NOT_FOUND"
  | "EMPLOYEE_NOT_FOUND"
  | "DRAFT_NOT_FOUND"
  | "INVOICE_NOT_DRAFT"
  | "INVALID_WORKSPACE_DATA";

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
```

---

## 2. Service Interface (`DraftInvoiceService` / `InvoicingEngine`)

### 2.1 `draftInvoice(request: DraftInvoiceRequest): ServiceResult<DraftInvoiceOutcome>`

Creates (or replaces an existing open draft for the same project) a `draft` invoice for a project and inclusive date range.

**Request JSON**:
```json
{
  "project_id": "PRJ-A",
  "start_date": "2026-04-01",
  "end_date": "2026-04-14",
  "invoice_date": "2026-04-14"
}
```
- `project_id` (required, string)
- `start_date` (required, `YYYY-MM-DD`)
- `end_date` (required, `YYYY-MM-DD`, must be `>= start_date`)
- `invoice_date` (optional, `YYYY-MM-DD`; defaults to workspace `meta.today`)

**Success Response — Draft Created (`outcome: "drafted"`)**:
```json
{
  "ok": true,
  "data": {
    "outcome": "drafted",
    "replaced_draft_id": null,
    "invoice": {
      "id": "INV-1042",
      "client_id": "CL-100",
      "project_id": "PRJ-A",
      "invoice_date": "2026-04-14",
      "billing_period": { "start_date": "2026-04-01", "end_date": "2026-04-14" },
      "currency": "USD",
      "status": "draft",
      "lines": [
        { "source_id": "TE-0401", "kind": "labor", "description": "Client call - door hardware", "quantity": 0.333333, "rate": 150.00, "amount": 50.00, "taxable": false }
      ],
      "subtotal": 855.20,
      "tax": 21.05,
      "total": 876.25,
      "retainer_applied": 500.00,
      "amount_due": 376.25,
      "payments": []
    }
  }
}
```

**Success Response — Nothing Billable (`outcome: "no_billable_items"`)**:
```json
{
  "ok": true,
  "data": {
    "outcome": "no_billable_items",
    "project_id": "PRJ-A",
    "billing_period": { "start_date": "2026-05-01", "end_date": "2026-05-14" },
    "message": "No unbilled items or fixed-fee progress delta found for PRJ-A in 2026-05-01..2026-05-14."
  }
}
```
- Does **not** save an empty draft invoice and leaves any pre-existing open `draft` invoice for that project untouched.

**Error Cases**:
- `INVALID_DATE`: malformed or non-existent calendar date in `start_date`, `end_date`, or `invoice_date`.
- `INVALID_DATE_RANGE`: `start_date > end_date`.
- `PROJECT_NOT_FOUND`: `project_id` not in store.
- `CLIENT_NOT_FOUND`: project's `client_id` not in store.
- `EMPLOYEE_NOT_FOUND`: an eligible unbilled time entry references an unknown `employee_id`.
- `INVALID_INPUT`: invalid negative/NaN numeric values (rates, hours, cost, percentages outside valid bounds).

---

### 2.2 `listDrafts(request?: ListDraftsRequest): ServiceResult<ListDraftsResponse>`

Lists all saved `draft` invoices (excluding `posted` and `voided`), ordered by `id`, dynamically recalculated against live store state.

**Request JSON** (optional):
```json
{
  "project_id": "PRJ-A"
}
```

**Success Response JSON**:
```json
{
  "ok": true,
  "data": {
    "drafts": [
      {
        "id": "INV-1042",
        "project_id": "PRJ-A",
        "client_id": "CL-100",
        "invoice_date": "2026-04-14",
        "billing_period": { "start_date": "2026-04-01", "end_date": "2026-04-14" },
        "currency": "USD",
        "subtotal": 855.20,
        "tax": 21.05,
        "total": 876.25,
        "retainer_applied": 500.00,
        "amount_due": 376.25,
        "line_count": 12
      }
    ]
  }
}
```

---

### 2.3 `getDraft(request: GetDraftRequest): ServiceResult<GetDraftResponse>`

Retrieves a single saved `draft` invoice by ID, dynamically recalculated against live store state with full itemized lines for pre-post review.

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
    "invoice": {
      "id": "INV-1042",
      "status": "draft",
      "lines": [],
      "subtotal": 855.20,
      "tax": 21.05,
      "total": 876.25,
      "retainer_applied": 500.00,
      "amount_due": 376.25
    }
  }
}
```

**Error Cases**:
- `DRAFT_NOT_FOUND`: no invoice exists with `invoice_id`.
- `INVOICE_NOT_DRAFT`: invoice exists (e.g., `INV-1041`) but its `status` is not `"draft"`.

---

## 3. Console / Bash CLI Contract (JSON-In / JSON-Out)

Thin adapter over `InvoicingEngine` (no domain logic in CLI). All structured outputs go to `stdout` as JSON; exit code `0` on `ok: true`, exit code `1` on `ok: false` or CLI parse error.

### Commands

1. **Draft one project**:
   ```bash
   npm run cli -- draft --fixture fixture.json --input '{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}'
   ```
   (Also supports reading JSON request from `stdin` when `--input` is omitted.)

2. **Batch / session commands via JSON script (for stateful in-memory multi-step CLI runs such as draft → list-drafts → get-draft)**:
   ```bash
   npm run cli -- run --fixture fixture.json --input '[
     {"command":"draft","payload":{"project_id":"PRJ-A","start_date":"2026-04-01","end_date":"2026-04-14"}},
     {"command":"draft","payload":{"project_id":"PRJ-B","start_date":"2026-04-01","end_date":"2026-04-14"}},
     {"command":"list-drafts","payload":{}},
     {"command":"get-draft","payload":{"invoice_id":"INV-1042"}}
   ]'
   ```
   Because Constitution Principle I forbids disk persistence and restarts clear state, the `run` command executes a JSON array of commands against one in-memory engine instance and emits a JSON array of `ServiceResult` responses on `stdout`.

3. **Individual single-command aliases**:
   - `draft` — invokes `engine.draftInvoice(payload)`
   - `list-drafts` — invokes `engine.listDrafts(payload)`
   - `get-draft` — invokes `engine.getDraft(payload)`
