<!--
Sync Impact Report — 1.0.0 → 2.0.0 (MAJOR, 2026-12-15)
- Version change: 1.0.0 → 2.0.0
- Modified principles: II. Monetary Precision to 4 Decimal Places
  → II. Monetary Precision to 2 Decimal Places
- Added sections: none
- Removed sections: none
- Follow-up: Technology & Runtime Constraints money bullet updated to 2 dp;
  ASSUMPTIONS.md holds product clarifications (Q1–Q10)
-->
# Ledgerline Invoicing Engine Constitution

This constitution holds durable, cross-cutting rules for the Invoicing Engine.
Feature behaviour belongs in `spec.md`; design choices in `plan.md` /
`research.md`. Product rules in `fixture.json` (`rules`) MUST NOT be contradicted
by any functional spec. Product assumptions live in `ASSUMPTIONS.md`.

## Core Principles

### I. In-Memory Data Only (NON-NEGOTIABLE)

- The engine MUST store all working state in an in-memory datastore.
- No relational database, document store, embedded DB, or disk-backed persistence
  layer MAY be introduced for engine state.
- Process restart MAY reset all state; durable recovery is out of scope for this
  implementation.
- Fixture / JSON load on startup is the only permitted seed path.

Rationale: keep the take-home and future embeddable core simple, portable, and
easy to reason about without platform storage concerns.

### II. Monetary Precision to 2 Decimal Places (NON-NEGOTIABLE)

- All monetary amounts MUST be computed with exact decimal (or integer
  minor-unit) arithmetic and **rounded to 2 decimal places** (quantum `$0.01`)
  for stored and printed money values, matching fixture invoice presentation
  (e.g. INV-1041 tax `4.54`).
- Floating-point binary types MUST NOT be used for money math.
- Rounding mode MUST be half-up to 2 decimal places unless a later constitution
  amendment says otherwise.
- Invoice totals printed for the client MUST still obey the fixture rule:
  *the invoice total must equal the sum of the lines the client sees, plus tax,
  as printed.*

Rationale: fixture and client-facing invoices use cent precision; printed totals
must reconcile at 2 dp.

### III. TypeScript, Simple & Documented

- Implementation language is **TypeScript only**.
- Code MUST stay small enough for a human to understand and debug without a
  platform UI: clear modules, explicit domain types, and comments where rules
  are non-obvious.
- Public engine methods and money/rounding helpers MUST be documented
  (JSDoc or equivalent).
- Prefer straightforward structures over frameworks, ORMs, or unnecessary
  abstraction layers.

Rationale: the engine is meant to become a loadable core later; clarity beats
cleverness.

### IV. Performance Budget — p99 < 200 ms (NON-NEGOTIABLE)

- Every public call into the Invoicing Engine MUST complete with **p99 latency
  under 200 ms** for the intended client-data input sizes (fixture-scale and
  documented stress cases).
- Plans and tasks MUST include how this budget is measured (unit/bench or timed
  scenario tests). Violations block “done”.

Rationale: the engine will later be embedded; synchronous billing calls must
stay snappy.

### V. Console / Bash as Sole User Interface

- The only user interface is the **bash/console** CLI.
- No web UI, desktop UI, or rich TUI framework is in scope.
- Operators invoke commands; the engine library remains callable without the CLI
  for unit tests and future platform embedding.

Rationale: matches the take-home constraint and keeps the core UI-agnostic.

### VI. Unit Tests for Every Public Method (NON-NEGOTIABLE)

- Every public method on the Invoicing Engine (and material helpers that encode
  billing/accounting rules) MUST have unit tests.
- Acceptance scenarios from functional specs and a maintained scenario pool
  (fixture-style JSON cases) MUST map to automated tests.
- Tests prove money, tax, retainer, period, and void/reversal behaviour — not
  only happy paths.

Rationale: silent money regressions are unacceptable; tests are the product
proof.

### VII. JSON Inputs and Outputs (NON-NEGOTIABLE)

- All calls into and out of the Invoicing Engine MUST use **JSON** for structured
  payloads (stdin/args → stdout for CLI; typed JSON-shaped objects in-process).
- Human-readable logs or stderr diagnostics are allowed; the contractual
  interface remains JSON.
- Schema of major commands (init/load, draft, post, void, close period, and any
  README-aligned run helpers) MUST be documented alongside specs.

Rationale: JSON keeps the engine embeddable and scriptable without a UI.

## Technology & Runtime Constraints

- **Storage:** in-memory only (Principle I); restart loses state.
- **Language:** TypeScript (Principle III).
- **UI:** console/bash only (Principle V).
- **I/O:** JSON in / JSON out (Principle VII).
- **Money:** 2 decimal places, exact arithmetic, half-up (Principle II).
- **Latency:** p99 < 200 ms per public call (Principle IV).
- **Fixture rules (binding):**
  1. Invoice total = sum of client-visible lines + tax, as printed.
  2. Retainers auto-apply when `retainer_auto_apply = true`.
  3. Nothing may be posted into a closed accounting period.
- **Currency:** configurable label/code; no FX conversion in this phase.
- **Accounting periods:** close on the 1st of the next month by default;
  close day MUST remain configurable; engine MAY auto-close when run reaches
  the configured close day (see `ASSUMPTIONS.md`).
- **Data trust:** inputs are assumed correct once entered; corrections are out
  of scope except **voiding invoices** (and consequent reversing entries).
- **Platform embedding:** design the engine as a loadable core; the host
  platform is out of scope now.
- **MVP scope:** prioritize README “What to build” (draft PRJ-A/B, post, void
  INV-1041, tests, DESIGN.md); defer payment recording unless later specified.

## Development Workflow & Quality Gates

- Spec Kit flow per feature (full path):
  `/speckit-constitution` (once) → `/speckit-specify` → `/speckit-clarify` →
  `/speckit-plan` → `/speckit-checklist` → `/speckit-tasks` →
  `/speckit-analyze` → `/speckit-implement` → `/speckit-converge`.
- Specs describe WHAT/WHY; mark unresolved items `[NEEDS CLARIFICATION]`.
- Every `plan.md` MUST include a Constitution Check against principles I–VII
  and the Technology & Runtime Constraints above.
- “Done” requires: unit coverage of public methods, scenario-pool coverage for
  money rules, and evidence that the 200 ms p99 budget holds for documented
  cases.
- Maintain `AI_LOG.md`, `ASSUMPTIONS.md`, and `PROMPTS.md` for process notes.

## Governance

- This constitution supersedes conflicting informal practices for this repo.
- Amendments use `/speckit-constitution`, are reviewed by the project owner,
  and are versioned semantically:
  - **MAJOR:** removed or redefined NON-NEGOTIABLE principles
  - **MINOR:** new principle or materially expanded section
  - **PATCH:** clarifications and non-semantic wording
- Conflicts with `fixture.json` `rules` are resolved in favor of those rules
  unless the constitution is explicitly amended and the fixture updated
  together.
- Coding agents treat this file as the compliance baseline for every plan and
  implementation task.

**Version**: 2.0.0 | **Ratified**: 2026-12-15 | **Last Amended**: 2026-12-15
