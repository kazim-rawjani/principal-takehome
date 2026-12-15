# Tasks

## Setup

- [x] TypeScript project, Node test runner, no runtime dependencies

## Foundational

- [x] Cent rounding that reproduces `INV-1041` tax of 4.54
- [x] Load `fixture.json` and reject a currency that would require conversion
- [x] In-memory state with restart

## Draft

- [x] PRJ-A April 1–14 draft: gross lines, write-downs, labor overage, expense tax, retainer
- [x] PRJ-B credit memo for the drop from 60% to 55%
- [x] Draft does not mark usage billed

## Post, payment, void, close

- [x] Post balanced journals and apply retainer
- [x] `runUpTo` posts one document per project and a later run does not double-bill
- [x] Payment journal, including an optional merchant fee
- [x] Void `INV-1041` with open-period reversals and restored retainer and labor
- [x] Refuse posting and void into closed March
- [x] Close a period only on or after the configured close day

## Proof

- [x] Unit tests for the money, the boundaries, and the fixture rules
- [x] Scenario pool in `scenarios/billing-cases.json`
- [x] p99 client-data input under 200 ms
- [x] `DESIGN.md`, `ASSUMPTIONS.md`, and `AI_LOG.md`
