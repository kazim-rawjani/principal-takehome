# AI log

Timestamps are America/New_York (UTC-5).

## Summary

On 2026-12-15 the sources were compared and Spec Kit was started through constitution, specify, and clarify. Planning and implementation did not start. No billing behavior was assumed. Misalignments are in `specs/001-ledgerline-invoicing/alignment-review.md`. Refused guesses are in `ASSUMPTIONS.md`.

## User prompts

### 2026-12-15T11:58:00-05:00

Review `PROMPTS.md`. Use the GitHub Spec Kit workflow to walk through it, implement, and review the project against `fixture.json` and `README.md`. Report documents that are not aligned. Ask questions instead of assuming. If an assumption is made, record it in a separate artifact.

## AI activity

### 2026-12-15T12:10:00-05:00 — source review and Spec Kit clarify gate

Read `PROMPTS.md`, `README.md`, and `fixture.json`. Checked the Spec Kit command order against the published workflow: constitution, specify, clarify, plan, checklist, tasks, analyze, implement, converge.

Wrote:

- `.specify/memory/constitution.md`
- `.specify/feature.json`
- `specs/001-ledgerline-invoicing/spec.md`
- `specs/001-ledgerline-invoicing/alignment-review.md`
- `specs/001-ledgerline-invoicing/TODO.md`
- `specs/001-ledgerline-invoicing/checklists/requirements.md`
- `specs/001-ledgerline-invoicing/modules/01-fixture-rules.md`
- `specs/001-ledgerline-invoicing/modules/02-draft-invoice.md`
- `specs/001-ledgerline-invoicing/modules/03-post-journal.md`
- `specs/001-ledgerline-invoicing/modules/04-void-invoice.md`
- `specs/001-ledgerline-invoicing/modules/05-periods-currency-input.md`
- `specs/001-ledgerline-invoicing/modules/06-engine-boundary.md`
- `ASSUMPTIONS.md`

Stopped before `/speckit.plan`. The clarify gate allows at most five questions in a round. Five were asked. Further questions are queued in the spec and were not guessed.

Where the model would usually have been weak: filling the percent-complete decrease, the labor cap, write-down presentation, tax rounding, and the void date with a conventional accounting treatment. Those were not written into the spec as requirements. `ASSUMPTIONS.md` lists them as refused.

### 2026-12-15 — clarify answers encoded, then implemented

The user answered the five questions:

- Both lifecycles. Record `PROMPTS.md` as assumptions.
- Journals on post and on payment.
- Void reverses in the open period.
- PRJ-B decrease is a separate credit.
- Full lines plus a separate adjustment line, using an overage on usage and on percent complete.

Those are ACC-1 through DEC-6. The percent-complete overage was implemented as a $2,500 credit (`50000 * (60 - 55) / 100`), not as a negative invoice line. Labor above the $10,000 cap is one overage line. That reading of "overages on usages for percent completed" can be wrong if a different split was intended. It is DEC-6 and M-3, and `DESIGN.md` asks Accounting to confirm it.

Where the model was checked instead of trusted:

- `INV-1041` tax is the rounding oracle. `55.00 * 8.25% = 4.5375` must print as `4.54`. `percentCents` is tested against that.
- The first credit-date check used an anchored regex, so `"PM, 2026-04-13"` did not parse and the credit was issued for every range. The April 1–12 test failed and the parser was fixed to find the date inside the string.
- Journal reversals keep the original line order with debit and credit swapped. The void test was aligned to that, not to a reordered "credits first" layout.
- No HTTP server was added. `PROMPTS.md` says API and platform-out-of-scope; M-7 defines API as the in-process methods. The p99 test calls `acceptClientData` 200 times.

`npm test`: 22 tests passed. `tsc --noEmit` is clean after `allowImportingTsExtensions` was set so Node can run the `.ts` files directly.

## Manual edits

None recorded. Files in this session were written by the agent. No hand edit by the user is known yet.
