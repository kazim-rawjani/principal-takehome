# Module: Fixture rules

**Status**: specified from `fixture.json` `rules` and `PROMPTS.md` item 4

## Requirements

- The invoice total equals the sum of the lines the client sees, plus tax, as printed.
- Retainers apply automatically when `retainer_auto_apply` is true.
- Nothing is posted into a closed accounting period.

## Boundary

These three rules constrain every other module. They do not define bill-max presentation, write-down order, percent-complete decreases, rounding, or how a void is recorded. Those stay in the modules that own them, as `NEEDS CLARIFICATION`.
