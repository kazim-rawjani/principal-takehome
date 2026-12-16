import { describe, expect, it } from "vitest";
import type { Invoice, JournalEntry } from "../../src/domain/types.js";
import {
  buildPostingJournalEntries,
  deriveJournalEntryPrefix,
  verifyJournalEntryBalanced,
  verifyPostedInvoiceReconciliation,
  verifyTrialBalance
} from "../../src/services/journal-builder-service.js";

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "INV-1042",
    client_id: "CL-100",
    project_id: "PRJ-A",
    invoice_date: "2026-04-14",
    billing_period: { start_date: "2026-04-01", end_date: "2026-04-14" },
    currency: "USD",
    status: "posted",
    lines: [],
    subtotal: 0,
    tax: 0,
    total: 0,
    retainer_applied: 0,
    amount_due: 0,
    payments: [],
    ...overrides
  };
}

describe("journal-builder-service", () => {
  it("derives deterministic JE-<suffix> prefixes matching fixture convention", () => {
    expect(deriveJournalEntryPrefix("INV-1041")).toBe("JE-1041");
    expect(deriveJournalEntryPrefix("INV-1042")).toBe("JE-1042");
    expect(deriveJournalEntryPrefix("CUSTOM-9")).toBe("JE-CUSTOM-9");
  });

  it("builds balanced JE-1042-1 and JE-1042-2 for PRJ-A (hourly + Bill Max overage + net write-downs + tax + retainer)", () => {
    const prjA = makeInvoice({
      id: "INV-1042",
      lines: [
        { source_id: "TE-0401", kind: "labor", description: "Call 1", quantity: 0.333333, rate: 150, amount: 50, taxable: false },
        { source_id: "TE-0402", kind: "labor", description: "Call 2", quantity: 0.333333, rate: 150, amount: 50, taxable: false },
        { source_id: "TE-0403", kind: "labor", description: "Call 3", quantity: 0.333333, rate: 150, amount: 50, taxable: false },
        { source_id: "TE-0404", kind: "labor", description: "Drawings", quantity: 2.5, rate: 150, amount: 375, taxable: false },
        { source_id: "TE-0405", kind: "labor", description: "Specs", quantity: 1.75, rate: 125, amount: 218.75, taxable: false },
        { source_id: "TE-0406", kind: "labor", description: "Rework (net after 20% wd)", quantity: 3, rate: 100, amount: 300, taxable: false },
        { source_id: "TE-0407", kind: "labor", description: "Coord", quantity: 0.45, rate: 125, amount: 56.25, taxable: false },
        { source_id: "TE-0408", kind: "labor", description: "Site notes", quantity: 0.75, rate: 150, amount: 112.5, taxable: false },
        { source_id: null, kind: "overage_adjustment", description: "Bill Max overage adjustment", quantity: 1, rate: -612.5, amount: -612.5, taxable: false },
        { source_id: "EX-0401", kind: "expense", description: "Mileage", quantity: 1, rate: 44, amount: 44, taxable: true },
        { source_id: "EX-0402", kind: "expense", description: "Printing (net after 10% wd)", quantity: 1, rate: 79.2, amount: 79.2, taxable: true },
        { source_id: "EX-0403", kind: "expense", description: "Travel", quantity: 1, rate: 132, amount: 132, taxable: true }
      ],
      subtotal: 855.2,
      tax: 21.05,
      total: 876.25,
      retainer_applied: 500,
      amount_due: 376.25
    });

    const entries = buildPostingJournalEntries(prjA, "2026-04-14");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      id: "JE-1042-1",
      date: "2026-04-14",
      source: "INV-1042",
      memo: "Post invoice INV-1042",
      lines: [
        { account: "1200", debit: 876.25, credit: 0 },
        { account: "4900", debit: 612.5, credit: 0 },
        { account: "4000", debit: 0, credit: 1212.5 },
        { account: "4100", debit: 0, credit: 255.2 },
        { account: "2100", debit: 0, credit: 21.05 }
      ]
    });
    expect(entries[1]).toEqual({
      id: "JE-1042-2",
      date: "2026-04-14",
      source: "INV-1042",
      memo: "Apply retainer to INV-1042",
      lines: [
        { account: "2200", debit: 500, credit: 0 },
        { account: "1200", debit: 0, credit: 500 }
      ]
    });

    expect(verifyJournalEntryBalanced(entries[0]!)).toBe(true);
    expect(verifyJournalEntryBalanced(entries[1]!)).toBe(true);
    expect(verifyTrialBalance(entries)).toEqual({
      balanced: true,
      totalDebits: 1988.75,
      totalCredits: 1988.75
    });
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: prjA,
        journalEntries: entries,
        projectBilledDelta: 600,
        clientRetainerDelta: 500
      })
    ).toEqual({ reconciled: true, discrepancies: [] });
  });

  it("omits 4900 and JE-2 for hourly invoices with no overage and zero retainer, and handles full retainer coverage", () => {
    const simple = makeInvoice({
      id: "INV-2001",
      lines: [
        { source_id: "TE-1", kind: "labor", description: "Work", quantity: 2, rate: 150, amount: 300, taxable: false },
        { source_id: "EX-1", kind: "expense", description: "Printing", quantity: 1, rate: 110, amount: 110, taxable: true }
      ],
      subtotal: 410,
      tax: 9.08,
      total: 419.08,
      retainer_applied: 0,
      amount_due: 419.08
    });

    const simpleJEs = buildPostingJournalEntries(simple, "2026-04-14");
    expect(simpleJEs).toHaveLength(1);
    expect(simpleJEs[0]!.lines).toEqual([
      { account: "1200", debit: 419.08, credit: 0 },
      { account: "4000", debit: 0, credit: 300 },
      { account: "4100", debit: 0, credit: 110 },
      { account: "2100", debit: 0, credit: 9.08 }
    ]);

    const fullRetainer = makeInvoice({
      id: "INV-2002",
      lines: [
        { source_id: "TE-2", kind: "labor", description: "Work", quantity: 3, rate: 150, amount: 450, taxable: false }
      ],
      subtotal: 450,
      tax: 0,
      total: 450,
      retainer_applied: 450,
      amount_due: 0
    });

    const fullJEs = buildPostingJournalEntries(fullRetainer, "2026-04-14");
    expect(fullJEs).toHaveLength(2);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: fullRetainer,
        journalEntries: fullJEs,
        projectBilledDelta: 450,
        clientRetainerDelta: 450
      })
    ).toEqual({ reconciled: true, discrepancies: [] });
  });

  it("builds balanced fixed-fee journals for downward credit (Dr 4000 / Cr 2300), positive progress, and mixed credit + expense invoices", () => {
    // PRJ-B downward credit (-$2,500)
    const creditInv = makeInvoice({
      id: "INV-1043",
      project_id: "PRJ-B",
      lines: [
        { source_id: "PRJ-B", kind: "fixed_fee", description: "Fixed-fee credit", quantity: 1, rate: -2500, amount: -2500, taxable: false }
      ],
      subtotal: -2500,
      tax: 0,
      total: -2500,
      retainer_applied: 0,
      amount_due: -2500
    });
    const creditJEs = buildPostingJournalEntries(creditInv, "2026-04-14");
    expect(creditJEs).toEqual([
      {
        id: "JE-1043-1",
        date: "2026-04-14",
        source: "INV-1043",
        memo: "Post invoice INV-1043",
        lines: [
          { account: "4000", debit: 2500, credit: 0 },
          { account: "2300", debit: 0, credit: 2500 }
        ]
      }
    ]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: creditInv,
        journalEntries: creditJEs,
        projectBilledDelta: -2500,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // Positive fixed-fee progress (+$7,500) with $500 retainer
    const progressInv = makeInvoice({
      id: "INV-2010",
      project_id: "PRJ-FF-POS",
      lines: [
        { source_id: "PRJ-FF-POS", kind: "fixed_fee", description: "Fixed-fee progress", quantity: 1, rate: 7500, amount: 7500, taxable: false }
      ],
      subtotal: 7500,
      tax: 0,
      total: 7500,
      retainer_applied: 500,
      amount_due: 7000
    });
    const progressJEs = buildPostingJournalEntries(progressInv, "2026-04-14");
    expect(progressJEs).toHaveLength(2);
    expect(progressJEs[0]!.lines).toEqual([
      { account: "1200", debit: 7500, credit: 0 },
      { account: "4000", debit: 0, credit: 7500 }
    ]);
    expect(progressJEs[1]!.lines).toEqual([
      { account: "2200", debit: 500, credit: 0 },
      { account: "1200", debit: 0, credit: 500 }
    ]);

    // Mixed negative net: -$2,500 fee + $200 expense + $16.50 tax = -$2,283.50
    const mixedNegInv = makeInvoice({
      id: "INV-2011",
      project_id: "PRJ-FF-MIX-NEG",
      lines: [
        { source_id: "PRJ-FF-MIX-NEG", kind: "fixed_fee", description: "Fixed-fee credit", quantity: 1, rate: -2500, amount: -2500, taxable: false },
        { source_id: "EX-MN-1", kind: "expense", description: "Printing", quantity: 1, rate: 200, amount: 200, taxable: true }
      ],
      subtotal: -2300,
      tax: 16.5,
      total: -2283.5,
      retainer_applied: 0,
      amount_due: -2283.5
    });
    const mixedNegJEs = buildPostingJournalEntries(mixedNegInv, "2026-04-14");
    expect(mixedNegJEs).toHaveLength(1);
    expect(mixedNegJEs[0]!.lines).toEqual([
      { account: "4000", debit: 2500, credit: 0 },
      { account: "4100", debit: 0, credit: 200 },
      { account: "2100", debit: 0, credit: 16.5 },
      { account: "2300", debit: 0, credit: 2283.5 }
    ]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: mixedNegInv,
        journalEntries: mixedNegJEs,
        projectBilledDelta: -2500,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // Mixed positive net: -$100 fee + $200 expense + $16.50 tax = +$116.50 with $50 retainer
    const mixedPosInv = makeInvoice({
      id: "INV-2012",
      project_id: "PRJ-FF-MIX-POS",
      lines: [
        { source_id: "PRJ-FF-MIX-POS", kind: "fixed_fee", description: "Fixed-fee credit", quantity: 1, rate: -100, amount: -100, taxable: false },
        { source_id: "EX-MP-1", kind: "expense", description: "Travel", quantity: 1, rate: 200, amount: 200, taxable: true }
      ],
      subtotal: 100,
      tax: 16.5,
      total: 116.5,
      retainer_applied: 50,
      amount_due: 66.5
    });
    const mixedPosJEs = buildPostingJournalEntries(mixedPosInv, "2026-04-14");
    expect(mixedPosJEs).toHaveLength(2);
    expect(mixedPosJEs[0]!.lines).toEqual([
      { account: "1200", debit: 116.5, credit: 0 },
      { account: "4000", debit: 100, credit: 0 },
      { account: "4100", debit: 0, credit: 200 },
      { account: "2100", debit: 0, credit: 16.5 }
    ]);
    expect(mixedPosJEs[1]!.lines).toEqual([
      { account: "2200", debit: 50, credit: 0 },
      { account: "1200", debit: 0, credit: 50 }
    ]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: mixedPosInv,
        journalEntries: mixedPosJEs,
        projectBilledDelta: -100,
        clientRetainerDelta: 50
      })
    ).toEqual({ reconciled: true, discrepancies: [] });
  });

  it("handles zero-total invoices (exhausted Bill Max Dr 4900 / Cr 4000 and 100% write-down producing 0 JEs)", () => {
    const exhaustedCap = makeInvoice({
      id: "INV-2020",
      lines: [
        { source_id: "TE-EXH-1", kind: "labor", description: "Post-cap", quantity: 2, rate: 150, amount: 300, taxable: false },
        { source_id: null, kind: "overage_adjustment", description: "Bill Max overage", quantity: 1, rate: -300, amount: -300, taxable: false }
      ],
      subtotal: 0,
      tax: 0,
      total: 0,
      retainer_applied: 0,
      amount_due: 0
    });
    const exhaustedJEs = buildPostingJournalEntries(exhaustedCap, "2026-04-14");
    expect(exhaustedJEs).toEqual([
      {
        id: "JE-2020-1",
        date: "2026-04-14",
        source: "INV-2020",
        memo: "Post invoice INV-2020",
        lines: [
          { account: "4900", debit: 300, credit: 0 },
          { account: "4000", debit: 0, credit: 300 }
        ]
      }
    ]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: exhaustedCap,
        journalEntries: exhaustedJEs,
        projectBilledDelta: 0,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    const fullWriteDown = makeInvoice({
      id: "INV-2021",
      lines: [
        { source_id: "TE-WD-1", kind: "labor", description: "Free work", quantity: 2, rate: 0, amount: 0, taxable: false },
        { source_id: "EX-WD-1", kind: "expense", description: "Free print", quantity: 1, rate: 0, amount: 0, taxable: true }
      ],
      subtotal: 0,
      tax: 0,
      total: 0,
      retainer_applied: 0,
      amount_due: 0
    });
    const wdJEs = buildPostingJournalEntries(fullWriteDown, "2026-04-14");
    expect(wdJEs).toEqual([]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: fullWriteDown,
        journalEntries: wdJEs,
        projectBilledDelta: 0,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });
  });

  it("detects unbalanced entries, invalid lines, and reconciliation discrepancies", () => {
    const unbalanced: JournalEntry = {
      id: "JE-BAD-1",
      date: "2026-04-14",
      source: "INV-9999",
      memo: "Unbalanced",
      lines: [
        { account: "1200", debit: 100.01, credit: 0 },
        { account: "4000", debit: 0, credit: 100.0 }
      ]
    };
    expect(verifyJournalEntryBalanced(unbalanced)).toBe(false);
    expect(verifyTrialBalance([unbalanced]).balanced).toBe(false);

    const bothPositive: JournalEntry = {
      id: "JE-BAD-2",
      date: "2026-04-14",
      source: "INV-9999",
      memo: "Both sides set",
      lines: [
        { account: "1200", debit: 50, credit: 50 },
        { account: "4000", debit: 0, credit: 0 }
      ]
    };
    expect(verifyJournalEntryBalanced(bothPositive)).toBe(false);

    const singleLine: JournalEntry = {
      id: "JE-BAD-3",
      date: "2026-04-14",
      source: "INV-9999",
      memo: "Too few lines",
      lines: [{ account: "1200", debit: 50, credit: 0 }]
    };
    expect(verifyJournalEntryBalanced(singleLine)).toBe(false);

    const subCentLine: JournalEntry = {
      id: "JE-BAD-4",
      date: "2026-04-14",
      source: "INV-9999",
      memo: "Sub-cent amount must be rejected",
      lines: [
        { account: "1200", debit: 100.004, credit: 0 },
        { account: "4000", debit: 0, credit: 100.0 }
      ]
    };
    expect(verifyJournalEntryBalanced(subCentLine)).toBe(false);
    expect(verifyTrialBalance([subCentLine]).balanced).toBe(false);

    const validInv = makeInvoice({
      id: "INV-3000",
      lines: [{ source_id: "TE-1", kind: "labor", description: "Work", quantity: 1, rate: 100, amount: 100, taxable: false }],
      subtotal: 100,
      tax: 0,
      total: 100,
      retainer_applied: 0,
      amount_due: 100
    });
    const validJEs = buildPostingJournalEntries(validInv, "2026-04-14");
    const badDelta = verifyPostedInvoiceReconciliation({
      invoice: validInv,
      journalEntries: validJEs,
      projectBilledDelta: 99.99,
      clientRetainerDelta: 0.01
    });
    expect(badDelta.reconciled).toBe(false);
    expect(badDelta.discrepancies.length).toBeGreaterThanOrEqual(2);
  });
});
