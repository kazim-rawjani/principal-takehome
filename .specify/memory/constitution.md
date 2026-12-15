# Ledgerline Constitution

## Core Principles

### Fixture rules bind every spec

The three rules in `fixture.json` are mandatory. An invoice total equals the sum of the lines the client sees, plus tax, as printed. A retainer is applied automatically when `retainer_auto_apply` is true. Nothing is posted into a closed accounting period.

### Do not invent billing policy

Where `README.md`, `PROMPTS.md`, and `fixture.json` disagree, or where a fixture value has no stated rule, the behavior stays marked `NEEDS CLARIFICATION`. Silence is not a decision. No later phase may fill that gap with an unstated formula, account, date, or document type.

### Prove the money with tests

TypeScript unit tests are required. A separate pool of scenario cases, modeled on `fixture.json`, is required for invoice and journal behavior. The graded bar from the README is that tests prove the money is right.

### In-memory engine, no UI, no platform

The deliverable is a core processing engine. Storage is in memory only. A restart clears state. There is no UI and no database. A surrounding platform is out of scope. The engine's API is its in-process TypeScript methods. Client-data input through that API stays under 200 ms at p99. There is no HTTP service in this build.

### Void is the only correction both sources name

`PROMPTS.md` says entered data is treated as correct and is not edited, except voided invoices. The README requires voiding `INV-1041` so that everything it did is undone. No other correction path is authorized by these sources.

## Source precedence

`README.md` is the take-home brief. `fixture.json` is the dataset and the three binding rules. `PROMPTS.md` is additional product instruction for this build. Precedence between them is not settled where they describe different lifecycles. Until that is answered, conflicting statements are both recorded and neither is implemented.

## Workflow gate

This project follows Spec Kit order:

`/speckit.constitution` → `/speckit.specify` → `/speckit.clarify` → `/speckit.plan` → `/speckit.checklist` → `/speckit.tasks` → `/speckit.analyze` → `/speckit.implement` → `/speckit.converge`

`/speckit.plan` and everything after it are blocked while a prioritized story still contains `NEEDS CLARIFICATION`.

## Governance

Principles in this file apply to every spec, plan, task, and test. An amendment is a new version of this file, dated, with the conflicting source quoted. Assumptions are recorded only in `ASSUMPTIONS.md`. An assumption is not in force until that file marks it accepted by the user.

**Version**: 1.1.0 | **Ratified**: 2026-12-15 | **Last Amended**: 2026-12-15
