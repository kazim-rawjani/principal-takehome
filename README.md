# Ledgerline — Principal Engineer take-home

Thanks for spending time on this. Ledgerline is a deliberately small invoicing engine for a professional-services firm. We use it to see how you plan, build, verify and explain financial software, and how you work with AI tools while you do it.

## Ground rules

- **Time box: 3 hours of effort.** You won't finish everything. Prioritize, and tell us what you cut and why. We grade judgment and verification, not volume.
- **AI tools are allowed and expected.** Claude, ChatGPT, Copilot, Cursor, agents: whatever you normally use. Using them well is part of what we're assessing.
- **Use your personal AI accounts, not your current employer's.** If you don't have a paid AI tool, tell us and we'll provide a temporary account or cover one month's subscription.
- **Any language.** C# or TypeScript preferred.
- Everything here is synthetic. There is nothing to look up.

## The data

`fixture.json` contains one client, two projects, time entries, expenses, a retainer balance, a chart of accounts, one invoice already posted in March with its journal entries, and the accounting periods. Today is **2026-04-14**.

Some things worth knowing (all are also in the fixture):

- **PRJ-A** is hourly, with a Bill Max (not-to-exceed) of $10,000 that applies to labor only. Expenses bill outside the cap.
- **PRJ-B** is a $50,000 fixed fee billed by percent complete. The PM has just updated percent complete.
- Expenses carry a markup. Expenses are taxable at 8.25%; labor is not.
- Some time entries and expenses carry a write-down percentage.
- The client has a retainer that is applied to invoices automatically.
- March is a closed accounting period. April is open.
- Rule: *the invoice total must equal the sum of the lines the client sees, plus tax, as printed.*

## What to build

1. **Draft an invoice** for a project and a date range: lines, subtotal, tax, retainer applied, amount due. Produce drafts for PRJ-A and PRJ-B for April 1–14.
2. **Post an invoice:** produce balanced journal entries against the chart of accounts in the fixture.
3. **Void INV-1041,** the invoice posted in March. Everything it did must be undone correctly.
4. **Tests** that prove the money is right.
5. **DESIGN.md** (one page at most): key decisions, assumptions, and the open questions you would take to Product or Accounting before shipping. Where the brief is ambiguous, make a sensible choice, implement it, and write it down here.
6. **AI_LOG.md:** the prompts that mattered, where the AI was wrong or weak, and how you caught it. A full transcript export is welcome but not required.

A console app or test suite is fine. No UI, database or API needed. In-memory is fine.

## Submitting

Send a zip or a private repo link **at least 48 hours before your live session**. Include a short note on how to run the tests.

## The live session (90 minutes)

We'll walk through your submission together, then do a change to it live, screen-shared, with your own AI tools. Come ready to explain any part of your code without the AI's help. We'll also talk through billing and accounting scenarios beyond what you built.

Questions about the brief are welcome. Send them to your recruiting contact. If you'd rather make an assumption and document it, that's fine too.
