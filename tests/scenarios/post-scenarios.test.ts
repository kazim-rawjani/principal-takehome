import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceData } from "../../src/domain/types.js";
import { DraftInvoiceService } from "../../src/services/draft-invoice-service.js";
import { InvoicingEngine } from "../../src/services/invoicing-engine.js";
import {
  verifyPostedInvoiceReconciliation,
  verifyTrialBalance
} from "../../src/services/journal-builder-service.js";
import { PostInvoiceService } from "../../src/services/post-invoice-service.js";
import { InMemoryInvoicingStore } from "../../src/store/in-memory-store.js";

function loadFixture(relativePath: string): WorkspaceData {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), relativePath), "utf-8")
  ) as WorkspaceData;
}

describe("Post Invoice Scenarios — root fixture.json (PRJ-A & PRJ-B)", () => {
  it("posts PRJ-A (INV-1042) and PRJ-B (INV-1043) with exact draft/posted/journal/balance reconciliation and balanced $5,748.29 workspace trial balance", () => {
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(loadFixture("fixture.json"));
    if (!storeRes.ok) throw new Error(storeRes.error.message);
    const store = storeRes.data;
    const engine = new InvoicingEngine(store);

    const draftA = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    const draftB = engine.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(draftA.ok && draftA.data.outcome === "drafted").toBe(true);
    expect(draftB.ok && draftB.data.outcome === "drafted").toBe(true);
    if (
      !draftA.ok || draftA.data.outcome !== "drafted" ||
      !draftB.ok || draftB.data.outcome !== "drafted"
    ) {
      return;
    }

    // Post PRJ-A (INV-1042)
    const prjABefore = store.getProjectById("PRJ-A")!;
    const clientBeforeA = store.getClientById("CL-100")!;
    const postA = engine.postInvoice({ invoice_id: draftA.data.invoice.id });
    expect(postA.ok).toBe(true);
    if (!postA.ok) return;

    // Exact alignment with reviewed draft
    expect(postA.data.invoice).toEqual({
      ...draftA.data.invoice,
      status: "posted"
    });
    expect(postA.data.journal_entries).toEqual([
      {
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
      },
      {
        id: "JE-1042-2",
        date: "2026-04-14",
        source: "INV-1042",
        memo: "Apply retainer to INV-1042",
        lines: [
          { account: "2200", debit: 500, credit: 0 },
          { account: "1200", debit: 0, credit: 500 }
        ]
      }
    ]);

    const prjAAfter = store.getProjectById("PRJ-A")!;
    const clientAfterA = store.getClientById("CL-100")!;
    expect(prjAAfter.contract_type === "hourly" && prjAAfter.labor_billed_to_date).toBe(10000);
    expect(clientAfterA.retainer_balance).toBe(0);

    const reconA = verifyPostedInvoiceReconciliation({
      invoice: postA.data.invoice,
      journalEntries: postA.data.journal_entries,
      projectBilledDelta:
        (prjAAfter.contract_type === "hourly" ? prjAAfter.labor_billed_to_date : 0) -
        (prjABefore.contract_type === "hourly" ? prjABefore.labor_billed_to_date : 0),
      clientRetainerDelta:
        (clientBeforeA.retainer_balance ?? 0) - (clientAfterA.retainer_balance ?? 0)
    });
    expect(reconA).toEqual({ reconciled: true, discrepancies: [] });

    // Post PRJ-B (INV-1043)
    const prjBBefore = store.getProjectById("PRJ-B")!;
    const clientBeforeB = store.getClientById("CL-100")!;
    const postB = engine.postInvoice({ invoice_id: draftB.data.invoice.id });
    expect(postB.ok).toBe(true);
    if (!postB.ok) return;

    expect(postB.data.invoice).toEqual({
      ...draftB.data.invoice,
      status: "posted"
    });
    expect(postB.data.journal_entries).toEqual([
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

    const prjBAfter = store.getProjectById("PRJ-B")!;
    const clientAfterB = store.getClientById("CL-100")!;
    expect(prjBAfter.contract_type === "fixed_fee" && prjBAfter.percent_complete_billed).toBe(55);
    expect(prjBAfter.contract_type === "fixed_fee" && prjBAfter.billed_to_date).toBe(27500);
    expect(clientAfterB.retainer_balance).toBe(0);

    const reconB = verifyPostedInvoiceReconciliation({
      invoice: postB.data.invoice,
      journalEntries: postB.data.journal_entries,
      projectBilledDelta:
        (prjBAfter.contract_type === "fixed_fee" ? prjBAfter.billed_to_date : 0) -
        (prjBBefore.contract_type === "fixed_fee" ? prjBBefore.billed_to_date : 0),
      clientRetainerDelta:
        (clientBeforeB.retainer_balance ?? 0) - (clientAfterB.retainer_balance ?? 0)
    });
    expect(reconB).toEqual({ reconciled: true, discrepancies: [] });

    // Re-drafting PRJ-A or PRJ-B for April 1-14 yields no_billable_items
    const redraftA = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(redraftA.ok && redraftA.data.outcome).toBe("no_billable_items");

    const redraftB = engine.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(redraftB.ok && redraftB.data.outcome).toBe("no_billable_items");

    // Full workspace trial balance across INV-1041 + INV-1042 + INV-1043 (5 entries)
    // 1059.54 + 200.00 + 1488.75 + 500.00 + 2500.00 = 5748.29
    const allJournals = engine.listJournalEntries();
    expect(allJournals.ok).toBe(true);
    if (!allJournals.ok) return;
    expect(allJournals.data.journal_entries).toHaveLength(5);
    expect(verifyTrialBalance(allJournals.data.journal_entries)).toEqual({
      balanced: true,
      totalDebits: 5748.29,
      totalCredits: 5748.29
    });
  });

  it("produces identical final balances and trial balance when posting PRJ-B before PRJ-A", () => {
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(loadFixture("fixture.json"));
    if (!storeRes.ok) throw new Error(storeRes.error.message);
    const store = storeRes.data;
    const engine = new InvoicingEngine(store);

    const draftA = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    const draftB = engine.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (
      !draftA.ok || draftA.data.outcome !== "drafted" ||
      !draftB.ok || draftB.data.outcome !== "drafted"
    ) {
      throw new Error("expected drafts");
    }

    // Post PRJ-B FIRST, then PRJ-A
    const postB = engine.postInvoice({ invoice_id: draftB.data.invoice.id });
    const postA = engine.postInvoice({ invoice_id: draftA.data.invoice.id });
    expect(postB.ok && postA.ok).toBe(true);
    if (!postB.ok || !postA.ok) return;

    expect(postA.data.invoice.retainer_applied).toBe(500);
    expect(postA.data.invoice.amount_due).toBe(376.25);
    expect(postB.data.invoice.amount_due).toBe(-2500);

    const prjA = store.getProjectById("PRJ-A")!;
    const prjB = store.getProjectById("PRJ-B")!;
    expect(prjA.contract_type === "hourly" && prjA.labor_billed_to_date).toBe(10000);
    expect(prjB.contract_type === "fixed_fee" && prjB.billed_to_date).toBe(27500);
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(0);

    const journals = engine.listJournalEntries();
    expect(journals.ok).toBe(true);
    if (journals.ok) {
      expect(verifyTrialBalance(journals.data.journal_entries)).toEqual({
        balanced: true,
        totalDebits: 5748.29,
        totalCredits: 5748.29
      });
    }
  });
});

describe("Post Invoice Scenarios — shared retainer, mixed fixed-fee, and zero-total edge cases", () => {
  it("recalculates shared client retainer live across sequential multi-project postings without over-applying", () => {
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(
      loadFixture("tests/scenarios/fixtures/post-shared-retainer.json")
    );
    if (!storeRes.ok) throw new Error(storeRes.error.message);
    const store = storeRes.data;
    const engine = new InvoicingEngine(store);

    // Draft all 3 projects before posting any
    const d1 = engine.draftInvoice({ project_id: "PRJ-S1", start_date: "2026-04-01", end_date: "2026-04-14" });
    const d2 = engine.draftInvoice({ project_id: "PRJ-S2", start_date: "2026-04-01", end_date: "2026-04-14" });
    const d3 = engine.draftInvoice({ project_id: "PRJ-S3", start_date: "2026-04-01", end_date: "2026-04-14" });
    if (
      !d1.ok || d1.data.outcome !== "drafted" ||
      !d2.ok || d2.data.outcome !== "drafted" ||
      !d3.ok || d3.data.outcome !== "drafted"
    ) {
      throw new Error("expected 3 drafts");
    }

    // Before posting, each draft previews against full $500 balance
    expect(d1.data.invoice.retainer_applied).toBe(300);
    expect(d2.data.invoice.retainer_applied).toBe(400);
    expect(d3.data.invoice.retainer_applied).toBe(200);

    // Post S1 ($300): consumes $300 retainer → $200 remaining
    const p1 = engine.postInvoice({ invoice_id: d1.data.invoice.id });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    expect(p1.data.invoice.retainer_applied).toBe(300);
    expect(p1.data.invoice.amount_due).toBe(0);
    expect(store.getClientById("CL-SHARED")?.retainer_balance).toBe(200);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: p1.data.invoice,
        journalEntries: p1.data.journal_entries,
        projectBilledDelta: 300,
        clientRetainerDelta: 300
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // Post S2 ($400): live recalc applies only remaining $200 → $200 due, $0 remaining
    const p2 = engine.postInvoice({ invoice_id: d2.data.invoice.id });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.data.invoice.retainer_applied).toBe(200);
    expect(p2.data.invoice.amount_due).toBe(200);
    expect(store.getClientById("CL-SHARED")?.retainer_balance).toBe(0);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: p2.data.invoice,
        journalEntries: p2.data.journal_entries,
        projectBilledDelta: 400,
        clientRetainerDelta: 200
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // Post S3 ($200): live recalc applies $0 retainer → $200 due, single JE only
    const p3 = engine.postInvoice({ invoice_id: d3.data.invoice.id });
    expect(p3.ok).toBe(true);
    if (!p3.ok) return;
    expect(p3.data.invoice.retainer_applied).toBe(0);
    expect(p3.data.invoice.amount_due).toBe(200);
    expect(p3.data.journal_entries).toHaveLength(1);
    expect(store.getClientById("CL-SHARED")?.retainer_balance).toBe(0);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: p3.data.invoice,
        journalEntries: p3.data.journal_entries,
        projectBilledDelta: 200,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // Total 2200 debits = $500 (500 -> 0); total net 1200 = $400 = sum(amount_due)
    const allJEs = engine.listJournalEntries();
    expect(allJEs.ok).toBe(true);
    if (allJEs.ok) {
      expect(verifyTrialBalance(allJEs.data.journal_entries)).toEqual({
        balanced: true,
        totalDebits: 1400,
        totalCredits: 1400
      });
    }
  });

  it("reconciles positive progress and mixed fixed-fee credit + taxable expense scenarios", () => {
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(
      loadFixture("tests/scenarios/fixtures/post-mixed-fixed-fee.json")
    );
    if (!storeRes.ok) throw new Error(storeRes.error.message);
    const store = storeRes.data;
    const engine = new InvoicingEngine(store);

    const cases = [
      {
        projectId: "PRJ-FF-POS",
        clientId: "CL-POS",
        expectedTotal: 7500,
        expectedRetainer: 500,
        expectedDue: 7000,
        expectedFeeDelta: 7500,
        expectedJEs: 2
      },
      {
        projectId: "PRJ-FF-MIX-NEG",
        clientId: "CL-MIX-NEG",
        expectedTotal: -2283.5,
        expectedRetainer: 0,
        expectedDue: -2283.5,
        expectedFeeDelta: -2500,
        expectedJEs: 1
      },
      {
        projectId: "PRJ-FF-MIX-POS",
        clientId: "CL-MIX-POS",
        expectedTotal: 116.5,
        expectedRetainer: 50,
        expectedDue: 66.5,
        expectedFeeDelta: -100,
        expectedJEs: 2
      }
    ] as const;

    for (const c of cases) {
      const clientBefore = store.getClientById(c.clientId)!;
      const projBefore = store.getProjectById(c.projectId)!;

      const draft = engine.draftInvoice({
        project_id: c.projectId,
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!draft.ok || draft.data.outcome !== "drafted") {
        throw new Error(`Expected draft for ${c.projectId}`);
      }

      const posted = engine.postInvoice({ invoice_id: draft.data.invoice.id });
      expect(posted.ok).toBe(true);
      if (!posted.ok) continue;

      expect(posted.data.invoice.total).toBe(c.expectedTotal);
      expect(posted.data.invoice.retainer_applied).toBe(c.expectedRetainer);
      expect(posted.data.invoice.amount_due).toBe(c.expectedDue);
      expect(posted.data.journal_entries).toHaveLength(c.expectedJEs);

      const clientAfter = store.getClientById(c.clientId)!;
      const projAfter = store.getProjectById(c.projectId)!;
      const feeDelta =
        (projAfter.contract_type === "fixed_fee" ? projAfter.billed_to_date : 0) -
        (projBefore.contract_type === "fixed_fee" ? projBefore.billed_to_date : 0);
      expect(feeDelta).toBe(c.expectedFeeDelta);

      const recon = verifyPostedInvoiceReconciliation({
        invoice: posted.data.invoice,
        journalEntries: posted.data.journal_entries,
        projectBilledDelta: feeDelta,
        clientRetainerDelta:
          (clientBefore.retainer_balance ?? 0) - (clientAfter.retainer_balance ?? 0)
      });
      expect(recon).toEqual({ reconciled: true, discrepancies: [] });
    }

    const ledger = engine.listJournalEntries();
    expect(ledger.ok && verifyTrialBalance(ledger.data.journal_entries).balanced).toBe(true);
  });

  it("handles exhausted Bill Max ($0 net), 100% write-down (0 JEs), retainer_auto_apply=false, full retainer cover, and closed-period rejection", () => {
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(
      loadFixture("tests/scenarios/fixtures/post-zero-and-edge-cases.json")
    );
    if (!storeRes.ok) throw new Error(storeRes.error.message);
    const store = storeRes.data;
    const draftService = new DraftInvoiceService(store);
    const postService = new PostInvoiceService(store, draftService);

    // 1. Exhausted Bill Max ($300 labor, -$300 overage → $0 total, Dr 4900 / Cr 4000)
    const dExh = draftService.draftInvoice({
      project_id: "PRJ-EXHAUSTED",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dExh.ok || dExh.data.outcome !== "drafted") throw new Error("expected draft");
    const pExh = postService.postInvoice({ invoice_id: dExh.data.invoice.id });
    expect(pExh.ok).toBe(true);
    if (!pExh.ok) return;
    expect(pExh.data.invoice.status).toBe("posted");
    expect(pExh.data.invoice.total).toBe(0);
    expect(pExh.data.journal_entries).toHaveLength(1);
    expect(pExh.data.journal_entries[0]!.lines).toEqual([
      { account: "4900", debit: 300, credit: 0 },
      { account: "4000", debit: 0, credit: 300 }
    ]);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: pExh.data.invoice,
        journalEntries: pExh.data.journal_entries,
        projectBilledDelta: 0,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });
    expect(
      store.getTimeEntriesByProject("PRJ-EXHAUSTED")[0]!.status
    ).toBe("billed");

    // 2. 100% write-down ($0 lines → 0 JEs, invoice posted, entries marked billed)
    const dWd = draftService.draftInvoice({
      project_id: "PRJ-FULL-WD",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dWd.ok || dWd.data.outcome !== "drafted") throw new Error("expected draft");
    const pWd = postService.postInvoice({ invoice_id: dWd.data.invoice.id });
    expect(pWd.ok).toBe(true);
    if (!pWd.ok) return;
    expect(pWd.data.invoice.status).toBe("posted");
    expect(pWd.data.journal_entries).toEqual([]);
    expect(store.getTimeEntriesByProject("PRJ-FULL-WD")[0]!.status).toBe("billed");
    expect(store.getExpensesByProject("PRJ-FULL-WD")[0]!.status).toBe("billed");
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: pWd.data.invoice,
        journalEntries: [],
        projectBilledDelta: 0,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // 3. retainer_auto_apply = false
    const dNa = draftService.draftInvoice({
      project_id: "PRJ-NO-AUTO",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dNa.ok || dNa.data.outcome !== "drafted") throw new Error("expected draft");

    // Verify closed March rejected before posting in April
    const closedAttempt = postService.postInvoice({
      invoice_id: dNa.data.invoice.id,
      posting_date: "2026-03-31"
    });
    expect(closedAttempt.ok).toBe(false);
    if (!closedAttempt.ok) expect(closedAttempt.error.code).toBe("ACCOUNTING_PERIOD_CLOSED");

    const pNa = postService.postInvoice({ invoice_id: dNa.data.invoice.id });
    expect(pNa.ok).toBe(true);
    if (!pNa.ok) return;
    expect(pNa.data.invoice.total).toBe(419.08);
    expect(pNa.data.invoice.retainer_applied).toBe(0);
    expect(pNa.data.journal_entries).toHaveLength(1);
    expect(store.getClientById("CL-NO-AUTO")?.retainer_balance).toBe(500);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: pNa.data.invoice,
        journalEntries: pNa.data.journal_entries,
        projectBilledDelta: 300,
        clientRetainerDelta: 0
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    // 4. Full retainer coverage ($450 invoice covered by $1,000 balance → $0 due, $550 left)
    const dFr = draftService.draftInvoice({
      project_id: "PRJ-FULL-RET",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dFr.ok || dFr.data.outcome !== "drafted") throw new Error("expected draft");
    const pFr = postService.postInvoice({ invoice_id: dFr.data.invoice.id });
    expect(pFr.ok).toBe(true);
    if (!pFr.ok) return;
    expect(pFr.data.invoice.retainer_applied).toBe(450);
    expect(pFr.data.invoice.amount_due).toBe(0);
    expect(pFr.data.journal_entries).toHaveLength(2);
    expect(store.getClientById("CL-FULL-RET")?.retainer_balance).toBe(550);
    expect(
      verifyPostedInvoiceReconciliation({
        invoice: pFr.data.invoice,
        journalEntries: pFr.data.journal_entries,
        projectBilledDelta: 450,
        clientRetainerDelta: 450
      })
    ).toEqual({ reconciled: true, discrepancies: [] });

    const allJEs = postService.listJournalEntries();
    expect(allJEs.ok && verifyTrialBalance(allJEs.data.journal_entries).balanced).toBe(true);
  });
});
