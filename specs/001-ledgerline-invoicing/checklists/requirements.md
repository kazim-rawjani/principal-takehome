# Requirements checklist

Checked after clarify round 1. The user answered the five blockers, and the remaining mechanics are written in `ASSUMPTIONS.md` rather than left implicit. A check means the requirement is specified. It does not by itself mean a test passed; `npm test` is that record.

- [x] Every prioritized user story can be tested without an unstated formula
- [x] Invoice creation has one trigger model: draft/post and run-up-to-date are both required
- [x] Journal creation happens on post and on payment
- [x] Void of `INV-1041` is an open-period reversal and does not post into March
- [x] PRJ-B below billed percent produces a credit memo
- [x] Bill-max overflow and write-downs are separate visible lines
- [x] Retainer application order and the meaning of the 500.00 balance are stated in `ASSUMPTIONS.md`
- [x] Rounding to the cent is stated
- [x] "API call" means an in-process engine call, measured on client-data input
- [x] Success criteria for the printed total, balanced journals, and the p99 budget are measurable
