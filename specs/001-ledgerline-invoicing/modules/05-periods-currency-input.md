# Module: Periods, currency, and engine input

**Status**: implemented. One currency, no conversion. Close is explicit and defaults to the 1st.

**Sources**: `PROMPTS.md` items 1, 2, and 13; fixture `meta`, `accounting_periods`.

## Stated

- Currency can be configured. No conversion is supported. The fixture currency is USD.
- A period closes on the 1st of the next month by default. That close day can be configured.
- The engine input includes a date to run up to, so invoices and journals can be generated, and an option to close the month when the closing day is reached.
- Fixture periods: 2026-03 closed (2026-03-01 through 2026-03-31); 2026-04 open (2026-04-01 through 2026-04-30). Today is 2026-04-14.

## NEEDS CLARIFICATION

- What a configurable currency changes: the engine default, the client, or each invoice.
- Whether “run up to a date” creates invoices by itself, or only bounds a draft the caller requested.
- Whether reaching the close day during a run closes the period, or only the explicit close option does.
- How a close on 2026-04-01 relates to work dated 2026-04-01 through 2026-04-14, which the README asks to draft while April is open.
