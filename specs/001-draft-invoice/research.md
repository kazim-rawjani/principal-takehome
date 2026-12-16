# Research & Technical Decisions: Draft Project Invoice (`001-draft-invoice`)

**Date**: 2026-12-16  
**Feature**: [spec.md](./spec.md)  
**Constitution**: `.specify/memory/constitution.md` v2.0.0

## Decision 1: Exact Decimal Arithmetic Strategy

- **Decision**: Implement a small, zero-dependency, BigInt-backed exact decimal and integer-cents module (`src/lib/money.ts`).
- **Rationale**:
  - Constitution Principle II forbids floating-point math for money and requires exact arithmetic rounded half-up to 2 decimal places (`$0.01`).
  - Representing exact decimal operands as `{ coef: bigint; scale: number }` handles arbitrary precision inputs like `hours = 0.333333`, `bill_rate = 150.00`, `markup_pct = 10`, `write_down_pct = 20`, and `tax.rate_pct = 8.25` with zero binary float drift (`0.333333 * 150 = 49.99995` exact → `5000n` cents = `$50.00`).
  - Once each printed line amount is rounded to integer cents (`Cents`), summing `subtotal`, computing overage, summing taxable lines, adding `tax`, and subtracting `retainer_applied` happen in exact integer cents, guaranteeing the fixture invariant (`total === sum(printed lines) + tax`) by construction.
  - Zero runtime dependencies keep the engine lightweight, auditably simple for a human to explain without external library internals, and well under the `200 ms` p99 budget.
- **Rounding Mode Detail**: Use symmetric **half-away-from-zero** (commercial half-up): when the discarded remainder is `>= 0.5` of a cent in magnitude, round away from zero (`+4.5375 → +4.54`, `+0.825 → +0.83`, `-0.825 → -0.83`). This ensures `round(-x) === -round(x)` for credit lines and future void reversals.
- **Alternatives Considered**:
  - `decimal.js` / `big.js`: Mature libraries, but add a third-party runtime dependency for a small set of operations (`parse`, `mul`, `add`, `sub`, `roundHalfUpToCents`) that take ~100 lines of thoroughly unit-tested BigInt code.
  - Native JS `number` with `Math.round(x * 100)`: Rejected — violates Constitution Principle II and fails on binary float representations (e.g., `1.005 * 100 = 100.49999999999999`).

## Decision 2: Embeddable Service Architecture (Platform & Public API Readiness)

- **Decision**: Structure the engine as transport-agnostic, dependency-injected domain services behind a facade (`InvoicingEngine`) with a narrow `InvoicingStore` interface and a separate thin console CLI adapter (`src/cli/`).
- **Rationale**:
  - Meets the user's requirement (`ASSUMPTIONS.md` A23) that services can later be mounted inside a larger host platform or wrapped behind a public HTTP/RPC API without rewriting domain logic, while keeping both the host platform and any public API out of scope today.
  - Domain services accept plain JSON-serializable request objects and return structured JSON-serializable results (`ServiceResult<T>`) with typed machine-readable error codes (`PROJECT_NOT_FOUND`, `INVALID_DATE_RANGE`, etc.). A future API gateway only needs to map error codes to HTTP status codes.
  - Separating `InvoicingStore` (interface) from `InMemoryInvoicingStore` (implementation) satisfies Constitution Principle I (in-memory only, no DB) while keeping a clean seam for future persistent repositories in a host platform.
- **Alternatives Considered**:
  - Putting business logic directly in CLI command handlers: Rejected — would prevent platform embedding and fail unit-test modularity.
  - Building an Express/Fastify HTTP server now: Rejected — explicitly out of scope per `ASSUMPTIONS.md` A23 and Constitution Principle V (console/bash as sole UI).

## Decision 3: Dynamic Live Recalculation for Saved Drafts

- **Decision**: Store lightweight draft metadata/snapshots (`id`, `project_id`, `client_id`, `invoice_date`, `billing_period`, `status: "draft"`) in the in-memory store, and route `draftInvoice`, `listDrafts`, and `getDraft` through a single pure computation helper (`computeDraftInvoice`) against live store state.
- **Rationale**:
  - Directly satisfies Clarifications Pass 2 Option C (`FR-014`, `FR-015`): listing or reviewing a saved draft always reflects live unbilled entries, live `labor_billed_to_date` / `percent_complete_current`, and live `client.retainer_balance`, without mutating underlying unbilled records or balances.
  - Reusing one pure computation pipeline guarantees zero drift between what `draftInvoice` produces and what `listDrafts`/`getDraft` report.
  - When a saved draft's live billable activity drops to zero (e.g., entries were billed elsewhere), recalculation returns `lines: []`, `line_count: 0`, and `$0.00` totals cleanly.
- **Alternatives Considered**:
  - Reading stale cached draft snapshots: Rejected during `/speckit-clarify` Pass 2 (user explicitly selected Option C).

## Decision 4: ISO Calendar Date Handling

- **Decision**: Represent all business dates (`YYYY-MM-DD`) as validated strings via `src/lib/dates.ts` (strict regex + real calendar day validation, e.g. rejecting `2026-02-30`), comparing lexicographically for inclusive `[start_date, end_date]` filtering.
- **Rationale**:
  - Avoids JS `Date` UTC/local timezone off-by-one bugs where `"2026-04-01"` parsed as UTC midnight shifts to March 31 in Americas timezones.
  - Lexicographical comparison of validated `YYYY-MM-DD` strings is exact, O(1), and deterministic across all machines.
- **Alternatives Considered**:
  - JS `Date` / `Date.parse`: Rejected — prone to timezone shift bugs and silently accepts invalid dates like `"2026-02-30"`.
  - `luxon` / `date-fns`: Unnecessary dependency for ISO date-only validation and range checks.

## Decision 5: TypeScript Toolchain & Testing Strategy

- **Decision**: Use strict TypeScript (`strict: true`, ESM, NodeNext) targeting Node.js (local `v26.15.0`) with **zero runtime dependencies** and minimal dev dependencies (`typescript`, `vitest`, `tsx`, `@types/node`).
- **Rationale**:
  - Constitution Principle III mandates TypeScript only and human-readable simplicity.
  - Constitution Principle VI requires unit tests for every public method plus a fixture-style scenario pool. `vitest` runs TypeScript tests directly, supports fast watch/CI runs, and integrates cleanly with high-resolution `performance.now()` timing for p99 latency checks (Constitution Principle IV).
  - `tsx` lets the thin console CLI run directly from TypeScript (`npm run cli -- ...`) as well as compiled `dist/` output via `tsc`.
- **Alternatives Considered**:
  - `jest` + `ts-jest`: Heavier configuration with ESM TypeScript compared to `vitest`.
  - `node --test` only: Viable zero-devDep fallback if offline, though `vitest` offers clearer assertions, coverage reporting, and ergonomics; keep tests standard enough that migrating is trivial if needed.

## Decision 6: Sequential Invoice ID Generation & Draft Replacement

- **Decision**: Initialize the next invoice sequence number from the maximum numeric suffix of existing `INV-<N>` invoices loaded from the workspace fixture (`INV-1041` → next is `INV-1042`). When `draftInvoice` is called for a project that already has a saved `draft` invoice, update/replace that project's draft in place (reusing its existing `id` or assigning the next ID — wait: reusing or replacing cleanly: replacing the existing draft record for that `project_id` so only one open `draft` exists per project).
- **Rationale**:
  - Matches `INV-1041` naming convention in `fixture.json`.
  - Replacing the open draft record for the same `project_id` (assigning a fresh sequential ID or keeping the draft slot unique per project; let's retain the existing draft's `id` when superseding in place OR assign a new ID and remove the old draft — replacing the old draft entry and keeping a single `draft` per project guarantees `listDrafts` never shows duplicate drafts for the same project). Retaining the superseded draft's ID vs assigning a new sequential ID: replacing the entry with a new sequential ID makes supersession traceable in logs/tests (`INV-1042` superseded by `INV-1044`) while ensuring at most one `draft` exists per project.
- **Alternatives Considered**:
  - Random UUIDs: Less human-friendly in a console CLI where a specialist types an invoice ID to review or post.
