# Module: Engine boundary

**Status**: implemented as in-process methods. p99 is measured on `acceptClientData`.

**Sources**: `PROMPTS.md` items 5–11; README ground rules and “what to build”.

## Stated

- The engine is a core processor. A platform is out of scope.
- No UI. No database. In-memory store only.
- Restart clears state.
- Tests are TypeScript unit tests, plus a scenario pool shaped like `fixture.json`.
- Entered data is treated as correct. Void is the named correction.
- Client-data input is specified at under 200 ms p99. The prompts call that an API call.

## NEEDS CLARIFICATION

- “API” is an HTTP service, or the in-process functions of the engine. The README says no API is needed. The prompts say the platform is out of scope.
- Whether the p99 budget applies to loading the fixture, to drafting one project, or to posting.
- Whether unbilled time and expenses can be replaced before they are invoiced. Item 6 forbids correction after entry except void. The README never asks for an edit path.

## Explicitly out of scope until a later product decision

A hosted platform, a user interface, a database, and currency conversion.
