# ASSUMPTIONS — Ledgerline Invoicing Engine

Canonical product/engineering assumptions after clarification (2026-12-15).
Constitution: `.specify/memory/constitution.md` v2.0.0. Binding fixture rules
remain in `fixture.json` → `rules`.

---

## Scope & platform

| ID | Assumption |
|----|------------|
| A1 | Engine is a **library + thin console CLI**; host platform is out of scope. |
| A5 | Seed path = load `fixture.json` (or equivalent JSON) into memory. |
| A6 | Simulated today is **2026-04-14** unless CLI overrides (`fixture.meta.today`). |
| A10 | **MVP prioritizes README**: draft PRJ-A & PRJ-B for Apr 1–14, post invoice + balanced JEs, void INV-1041 (full undo), money tests, `DESIGN.md`, `AI_LOG.md`. |
| A11 | **Payments / merchant fees (`6100`) deferred** for MVP — not in README “What to build”; fixture `payments: []` only. |
| A12 | **Q7 — CLI / run model follows README + fixture**: explicit console commands (load, draft, post, void, close-period / run-through as needed). No separate UI. Day-roll billing is expressed by running the engine **up to a date** (PROMPTS §13), not a background daemon. |

---

## Money, tax, write-downs

| ID | Assumption |
|----|------------|
| A13 | **Money rounds to 2 decimal places** (half-up), quantum `$0.01` (constitution II v2.0.0). Printed invoice math must still satisfy: total = sum(lines) + tax. |
| A14 | **Line pecking order and write-down formulae** are as documented in the subsections below (Q3). |
| A15 | **Bill Max / NTE on PRJ-A (Q2-c):** compute and show **full labor lines**; amount of labor above remaining bill max appears as a **Billing Adjustments (`4900`) line labeled as overage**; expenses remain outside the cap. Net client labor after the overage adjustment respects the NTE for amount due. Line-level write-downs (`TE-0406`, `EX-0402`) post directly at their printed net line amounts to `4000` / `4100` (reserving `4900` strictly for Bill Max overages so printed lines reconcile 1-to-1 with GL revenue accounts). |

### Pecking order (per billable line)

Apply steps **in this order**. Skip a step when the field is absent (`write_down_pct` missing ⇒ treat as `0`). Round to **2 dp half-up** at each money result that becomes a printed line amount (and again for tax / invoice totals so printed sums reconcile).

| Step | Name | Labor (time entry) | Expense |
|------|------|--------------------|---------|
| 1 | **Base** | `hours × employee.bill_rate` | `cost` |
| 2 | **Markup** | *(none — N/A)* | `base × (1 + markup_pct / 100)` |
| 3 | **Write-down** | `pre_wd × (1 − write_down_pct / 100)` | `pre_wd × (1 − write_down_pct / 100)` |
| 4 | **Line amount** | result of step 3 → invoice labor line | result of step 3 → invoice expense line |
| 5 | **Tax** (invoice-level on taxable lines) | not taxable | `line_amount × (tax.rate_pct / 100)` |

**Invoice roll-up order (after lines):**  
`subtotal = sum(line amounts)` → `tax = sum(tax on taxable lines)` → `total = subtotal + tax` → `retainer_applied` (after tax, A16) → `amount_due = total − retainer_applied`.  
Bill-max **overage** adjustment (A15) is applied against labor after labor line amounts are computed and before final `amount_due` / posted revenue split.

### Write-down & line formulae

Let `round2(x)` = half-up to 2 decimal places.  
Let `wd = write_down_pct` if present, else `0`.  
Let `mu = markup_pct` if present, else `0`.

**Labor line amount**

```text
labor_amount = round2( hours × bill_rate × (1 − wd / 100) )
```

**Expense line amount**

```text
expense_amount = round2( cost × (1 + mu / 100) × (1 − wd / 100) )
```

Equivalent stepwise (same pecking order):

```text
base            = cost
marked_up       = round2( base × (1 + mu / 100) )    # or defer round to final only; tests must match fixture
expense_amount  = round2( marked_up × (1 − wd / 100) )
```

**Invoice tax / totals**

```text
taxable_subtotal = sum(printed 2dp line amounts where taxable = true)
tax              = round2( taxable_subtotal × (tax.rate_pct / 100) )
subtotal         = sum(printed 2dp line amounts)
total            = subtotal + tax                                  # must equal printed lines + tax (fixture rule)
amount_due       = total − retainer_applied
```

**Worked checks from fixture**

| Source | Inputs | Formula result |
|--------|--------|----------------|
| EX-0301 (no write-down) | cost 50, mu 10%, tax 8.25% | amount `55.00`; tax `round2(55 × 0.0825) = 4.54` (matches INV-1041) |
| TE with wd (pattern) | e.g. hours, rate, wd 20% | `round2(hours × rate × 0.80)` |
| EX-0402 | cost 80, mu 10%, wd 10% | `round2(80 × 1.10 × 0.90) = round2(79.2) = 79.20` |

### Rationale (why this order)

Derived from fixture shapes:

1. **INV-1041 / EX-0301:** `cost=50`, `markup_pct=10` → line amount `55`. Markup is applied to cost **before** the client-facing amount.
2. **Write-down** is a % concession on what would otherwise be **billed**, so it runs **after** labor `hours × rate` or after marked-up expense — not on raw cost before markup.
3. **Tax:** `tax.applies_to: ["expense"]`; tax uses the **post-markup, post-write-down** expense line amount.

---

## Contract types

| ID | Assumption |
|----|------------|
| A8 | PRJ-B `%` is as-of `percent_complete_set_by` (2026-04-13); project row is authoritative. |
| A9 | If `percent_complete_current < percent_complete_billed`, draft a **credit / negative fixed-fee line** so billed aligns to current % (e.g. (60−55)% × $50,000 = **$2,500** credit); post journals by **Debiting `4000` (Fee Revenue - Labor)** to reverse prior fee revenue and **Crediting `2300` (Unapplied Client Credits)** for any negative invoice total (avoiding negative `1200` Accounts Receivable); then set billed % / billed-to-date to current. |
| A2 | Currency code configurable; **no FX**. |

---

## Retainer

| ID | Assumption |
|----|------------|
| A16 | **Q5:** Retainer auto-applies when `retainer_auto_apply=true`, **after tax**, reducing **`amount_due`** (`amount_due = total − retainer_applied`). Partial apply if balance &lt; due. Shared client retainer across projects: apply in draft/post order invoked by the operator (document order in DESIGN if both drafted in one run). |

---

## Void & periods

| ID | Assumption |
|----|------------|
| A17 | **Q6-b:** Void reversing journal entries are dated in an **open** period (e.g. void on 2026-04-14), not back-posted into closed March. |
| A18 | Void INV-1041 **fully undoes** effects: reverse/post offsetting JEs, restore retainer balance, set related TE/EX back to unbilled, roll back `labor_billed_to_date` / billed history as needed. Nothing new is posted *into* a closed period. |
| A3 | Accounting period close day defaults to **1st of next month**; configurable. |
| A19 | **Q9:** Engine **auto-closes** a period when a run reaches the configured close day (e.g. run-through past month end / close day). Explicit close remains available as a command. |
| A4 | Inputs trusted once entered; only void corrects posted invoices. |

---

## Non-functional

| ID | Assumption |
|----|------------|
| A20 | Public engine calls: **p99 &lt; 200 ms** (constitution IV). |
| A21 | Restart clears all in-memory state. |
| A22 | Unit tests for all public methods + fixture-style scenario pool. |
| A23 | **Embeddable service layer; platform & public API out of scope:** Invoicing engine services are designed as clean, transport-agnostic, JSON-serializable domain services with dependency-injected in-memory storage so they can later be embedded in a host platform or wrapped behind a public HTTP/RPC API without rewriting business logic. Both the host platform and any public network API (HTTP server, auth, routing, OpenAPI hosting) are **explicitly out of scope** for this implementation. |

---

## Clarification log (Q1–Q10)

| Q | Decision |
|---|----------|
| Q1 | Credit invoice/JEs when current % &lt; billed % (project data correct). |
| Q2 | (c) Full labor lines + `4900` **overage** adjustment vs bill max. |
| Q3 | Markup → write-down → tax pecking order as above (provisional; revisit with Accounting if needed). |
| Q4 | Round money to **2 dp**; constitution amended to v2.0.0. |
| Q5 | Retainer after tax on `amount_due`. |
| Q6 | (b) Open-period void date; restore retainer; rollback labor billed-to-date; unbill sources. |
| Q7 | Follow README + `fixture.json`: explicit console/JSON commands; run-up-to-date per PROMPTS §13. |
| Q8 | Follow README: no payment flows in MVP; post/void journals only. |
| Q9 | Auto-close on configured close day (assumption A19). |
| Q10 | README slice first; defer extras. |
| Q11 | Negative-total fixed-fee credit invoices (`PRJ-B` `-$2,500.00`) post **Dr `4000` (Fee Revenue - Labor) / Cr `2300` (Unapplied Client Credits)** (assumption A9, `002-post-invoice` clarification). |
| Q12 | Line-level write-downs (`TE-0406`, `EX-0402`) post at printed net line amounts to `4000` (`$1,212.50`) and `4100` (`$255.20`), reserving `4900` (`$612.50` Dr) strictly for Bill Max overage adjustments (assumption A15, `002-post-invoice` clarification). |
| Q13 | Posting recalculates saved drafts against live state at post time (handling sequential shared-retainer consumption across projects) and commits those reconciled figures, rejecting only if zero billable lines remain (`002-post-invoice` clarification). |
