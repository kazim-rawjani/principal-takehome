# Assumptions, Design, Specs, etc.

 0. Use the Github Speckit workflow to run all of the lifecycle phases and ask any questions to me to resolve any clarifications and note down assumptions, create smaller/modular functional specs and maintin a TODO list, from this list you need to also extract the assumptions, design, specs, plan, testing , performance etc.

---

## Speckit status (2026-12-15)

- Speckit initialized (`cursor-agent` skills under `.cursor/skills/`).
- Constitution: `.specify/memory/constitution.md` **v2.0.0** (money = **2 dp**).
- Assumptions: canonical file **`ASSUMPTIONS.md`** (Q1–Q10 resolved).
- Next: modular `/speckit-specify` → clarify → plan → checklist → tasks → analyze → implement → converge.

## Constitution → extracted constraints

| Area | Rule |
|------|------|
| Storage | In-memory only; restart resets state |
| Money | Exact decimal math; round to **2 dp** ($0.01), half-up |
| Language | TypeScript; simple, documented |
| Performance | Public calls **p99 < 200 ms** |
| UI | Bash/console only |
| Testing | Unit tests for all public methods + scenario pool |
| I/O | JSON in / JSON out |
| Fixture rules | Total = lines + tax; retainer auto-apply; no post to closed period |

## Extract pointers

| Topic | Where |
|-------|--------|
| Assumptions (all) | `ASSUMPTIONS.md` |
| Design (≤1 page) | `DESIGN.md` (to be written in implement phase) |
| Specs / plan / tasks | `.specify/` feature dirs via Speckit |
| Testing | Constitution VI + scenario pool (ASSUMPTIONS A22) |
| Performance | Constitution IV; ASSUMPTIONS A20 |

## Q7 / Q8 — aligned to README + fixture.json

**Q7 (UI / run):** Console (or test suite) only — per README. Engine inputs include run-up-to date and period close behaviour (PROMPTS §13); no web UI. Commands are explicit JSON/CLI invocations (load fixture, draft, post, void, run-through / auto-close).

**Q8 (payments):** README “What to build” is draft → post JEs → void INV-1041 → tests → DESIGN/AI_LOG. **Payment recording and merchant-fee JEs are out of MVP** even though COA has `6100` and invoices have `payments: []`. Posting an invoice still produces balanced JEs like JE-1041-1 / retainer apply JE-1041-2.

---

 1. Currency can be configurable but no conversions supported at this time.

 2. Accounting Period close on 1st of the next month by default and can be kept configurable.

 3. The tool I am building 'Invoicing Engine' will be accepting a project details to initialize the contract and then it will accept incoming usage log / data later as they come on each project, as the day changes the system will create invoice to be billed for client and on getting a payment system will create journal entries and when we select an option to post to journals.

 4. The invoicing engine will not deviate from the base requirements mentioned in fixure.json rules section for any functional specs that will be made.

 5. This engine needs to be developed in a way that can be later used as a core processing engine loaded up in some platform, currently platform is not part of the scope for now and will be created at some later stage.

 6. The invoicing engine currently assumes that data that is provided will always be correct and user will ensure that the data will no longer needs to be corrected once entered into the system except the voided invoices ask that will be allowed.

 7. The invoicing engine will use the set of unit tests and typescript only and no UI components to be built at this point.

 8. Similar to fixure.json create and maintain a pool of test cases for a good coverage of the functional testing for the invoicing engine scenario testing other than the unit testing.

 9. Ensure that the invoicing engine calls should be completed for input of client data under 200 ms as p99.

 10. For the data storage only use the in memory datastore and no actual database.

 11. When the invoicing engine re-starts then the system state get's to reset and all of the data can be lost for this implementation.

 12. The output of the invoicing engine is going to be the actual generated invoices and journals based on the input usage data and projects, labour, expense, chart of accounts etc. as mentioned in fixture.json

 13. The input of the invoicing engine is going to be the date for which the engine can be ran up to so that the invoices / journals can be generated and another option to close the month of the closing day is reached.


# Logging My Project Activities and AI Prompts / File Edits for later review
 Create a AI_LOG.md for all the AI related activities that is done for this project and record its summary separately along with the timestamps, also create a separate entries in that log to mention the manual edits and user prompts to record that.
