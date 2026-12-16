import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceData } from "../../src/domain/types.js";
import { InvoicingEngine } from "../../src/services/invoicing-engine.js";
import { verifyInvoiceReconciliation } from "../../src/services/line-pricing-service.js";
import { InMemoryInvoicingStore } from "../../src/store/in-memory-store.js";

function loadJson(relativePath: string): WorkspaceData {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), relativePath), "utf-8")
  ) as WorkspaceData;
}

describe("Draft invoice scenario pool (root fixture + scenario fixtures)", () => {
  it("golden fixture.json: drafts PRJ-A (INV-1042) and PRJ-B (INV-1043), verifies exact line amounts, reconciliation, list/review, and non-mutation", () => {
    const fixture = loadJson("fixture.json");
    const storeRes = InMemoryInvoicingStore.fromWorkspaceData(fixture);
    expect(storeRes.ok).toBe(true);
    if (!storeRes.ok) return;
    const store = storeRes.data;
    const before = store.getStateSnapshot();
    const engine = new InvoicingEngine(store);

    // 1. Draft PRJ-A (April 1–14, 2026)
    const prjARes = engine.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(prjARes.ok).toBe(true);
    if (!prjARes.ok || prjARes.data.outcome !== "drafted") return;

    const invA = prjARes.data.invoice;
    expect(invA.id).toBe("INV-1042");
    expect(invA.status).toBe("draft");
    expect(invA.lines.map((l) => [l.source_id, l.kind, l.rate, l.amount, l.taxable])).toEqual([
      ["TE-0401", "labor", 150, 50, false],
      ["TE-0402", "labor", 150, 50, false],
      ["TE-0403", "labor", 150, 50, false],
      ["TE-0404", "labor", 150, 375, false],
      ["TE-0405", "labor", 125, 218.75, false],
      ["TE-0406", "labor", 100, 300, false],
      ["TE-0407", "labor", 125, 56.25, false],
      ["TE-0408", "labor", 150, 112.5, false],
      [null, "overage_adjustment", -612.5, -612.5, false],
      ["EX-0401", "expense", 44, 44, true],
      ["EX-0402", "expense", 79.2, 79.2, true],
      ["EX-0403", "expense", 132, 132, true]
    ]);
    expect(invA.subtotal).toBe(855.2);
    expect(invA.tax).toBe(21.05);
    expect(invA.total).toBe(876.25);
    expect(invA.retainer_applied).toBe(500);
    expect(invA.amount_due).toBe(376.25);
    expect(verifyInvoiceReconciliation(invA)).toBe(true);

    // 2. Draft PRJ-B (April 1–14, 2026)
    const prjBRes = engine.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(prjBRes.ok).toBe(true);
    if (!prjBRes.ok || prjBRes.data.outcome !== "drafted") return;

    const invB = prjBRes.data.invoice;
    expect(invB.id).toBe("INV-1043");
    expect(invB.status).toBe("draft");
    expect(invB.lines).toHaveLength(1);
    expect(invB.lines[0]?.kind).toBe("fixed_fee");
    expect(invB.lines[0]?.amount).toBe(-2500);
    expect(invB.subtotal).toBe(-2500);
    expect(invB.tax).toBe(0);
    expect(invB.total).toBe(-2500);
    expect(invB.retainer_applied).toBe(0);
    expect(invB.amount_due).toBe(-2500);
    expect(verifyInvoiceReconciliation(invB)).toBe(true);

    // 3. List & Review flow
    const listRes = engine.listDrafts();
    expect(listRes.ok).toBe(true);
    if (!listRes.ok) return;
    expect(listRes.data.drafts).toEqual([
      {
        id: "INV-1042",
        project_id: "PRJ-A",
        client_id: "CL-100",
        invoice_date: "2026-04-14",
        billing_period: { start_date: "2026-04-01", end_date: "2026-04-14" },
        currency: "USD",
        subtotal: 855.2,
        tax: 21.05,
        total: 876.25,
        retainer_applied: 500,
        amount_due: 376.25,
        line_count: 12
      },
      {
        id: "INV-1043",
        project_id: "PRJ-B",
        client_id: "CL-100",
        invoice_date: "2026-04-14",
        billing_period: { start_date: "2026-04-01", end_date: "2026-04-14" },
        currency: "USD",
        subtotal: -2500,
        tax: 0,
        total: -2500,
        retainer_applied: 0,
        amount_due: -2500,
        line_count: 1
      }
    ]);

    const reviewA = engine.getDraft({ invoice_id: "INV-1042" });
    expect(reviewA.ok).toBe(true);
    if (reviewA.ok) expect(reviewA.data.invoice).toEqual(invA);

    const reviewPosted = engine.getDraft({ invoice_id: "INV-1041" });
    expect(reviewPosted.ok).toBe(false);
    if (!reviewPosted.ok) expect(reviewPosted.error.code).toBe("INVOICE_NOT_DRAFT");

    // 4. Strict non-mutation of source records
    const after = store.getStateSnapshot();
    expect(after.time_entries).toEqual(before.time_entries);
    expect(after.expenses).toEqual(before.expenses);
    expect(after.clients).toEqual(before.clients);
    expect(after.projects).toEqual(before.projects);
  });

  it("multi-expense-tax.json: computes tax once on printed taxable subtotal ($2.48, not $2.49)", () => {
    const engineRes = InvoicingEngine.fromJson(
      loadJson("tests/scenarios/fixtures/multi-expense-tax.json")
    );
    expect(engineRes.ok).toBe(true);
    if (!engineRes.ok) return;

    const res = engineRes.data.draftInvoice({
      project_id: "PRJ-TAX",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.data.outcome !== "drafted") return;

    const inv = res.data.invoice;
    expect(inv.subtotal).toBe(180);
    expect(inv.tax).toBe(2.48);
    expect(inv.total).toBe(182.48);
    expect(verifyInvoiceReconciliation(inv)).toBe(true);
  });

  it("bill-max-exhausted.json: offsets 100% of labor when cap is exhausted while billing expenses outside the cap", () => {
    const engineRes = InvoicingEngine.fromJson(
      loadJson("tests/scenarios/fixtures/bill-max-exhausted.json")
    );
    expect(engineRes.ok).toBe(true);
    if (!engineRes.ok) return;

    const res = engineRes.data.draftInvoice({
      project_id: "PRJ-EXHAUSTED",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.data.outcome !== "drafted") return;

    const inv = res.data.invoice;
    expect(inv.lines.map((l) => [l.kind, l.amount])).toEqual([
      ["labor", 300],
      ["overage_adjustment", -300],
      ["expense", 110]
    ]);
    expect(inv.subtotal).toBe(110);
    expect(inv.tax).toBe(9.08);
    expect(inv.total).toBe(119.08);
    expect(verifyInvoiceReconciliation(inv)).toBe(true);
  });

  it("fixed-fee-variants.json: handles positive progress, unchanged empty draft, and fixed-fee + taxable expenses", () => {
    const engineRes = InvoicingEngine.fromJson(
      loadJson("tests/scenarios/fixtures/fixed-fee-variants.json")
    );
    expect(engineRes.ok).toBe(true);
    if (!engineRes.ok) return;
    const engine = engineRes.data;

    const up = engine.draftInvoice({
      project_id: "PRJ-FF-UP",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(up.ok).toBe(true);
    if (up.ok && up.data.outcome === "drafted") {
      expect(up.data.invoice.subtotal).toBe(7500);
      expect(up.data.invoice.tax).toBe(0);
      expect(up.data.invoice.total).toBe(7500);
      expect(verifyInvoiceReconciliation(up.data.invoice)).toBe(true);
    }

    const flat = engine.draftInvoice({
      project_id: "PRJ-FF-FLAT",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(flat.ok).toBe(true);
    if (flat.ok) expect(flat.data.outcome).toBe("no_billable_items");

    const withExp = engine.draftInvoice({
      project_id: "PRJ-FF-EXP",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(withExp.ok).toBe(true);
    if (withExp.ok && withExp.data.outcome === "drafted") {
      expect(withExp.data.invoice.lines.map((l) => [l.kind, l.amount])).toEqual([
        ["fixed_fee", 3000],
        ["expense", 110]
      ]);
      expect(withExp.data.invoice.subtotal).toBe(3110);
      expect(withExp.data.invoice.tax).toBe(9.08);
      expect(withExp.data.invoice.total).toBe(3119.08);
      expect(verifyInvoiceReconciliation(withExp.data.invoice)).toBe(true);
    }
  });

  it("retainer-variants.json: covers partial apply, full cover, auto-apply disabled (hourly w/ Bill Max + write-downs + tax, omitted balance, and fixed-fee), and credit exclusion", () => {
    const engineRes = InvoicingEngine.fromJson(
      loadJson("tests/scenarios/fixtures/retainer-variants.json")
    );
    expect(engineRes.ok).toBe(true);
    if (!engineRes.ok) return;
    const engine = engineRes.data;

    // [projectId, subtotal, tax, total, retainer, amountDue]
    const cases: Array<[string, number, number, number, number, number]> = [
      ["PRJ-RET-PARTIAL", 900, 0, 900, 500, 400],
      ["PRJ-RET-FULL", 450, 0, 450, 450, 0],
      // PRJ-RET-OFF: $600 + $200 labor = $800, headroom $500 -> overage -$300 (net labor $500) + $79.20 expense -> subtotal $579.20, tax round2(79.20*8.25%)=$6.53, total=$585.73, retainer=$0, due=$585.73
      ["PRJ-RET-OFF", 579.2, 6.53, 585.73, 0, 585.73],
      // PRJ-RET-OFF-OMITTED (no retainer_balance field): $300 labor + $44 expense -> subtotal $344, tax round2(44*8.25%)=$3.63, total=$347.63, retainer=$0, due=$347.63
      ["PRJ-RET-OFF-OMITTED", 344, 3.63, 347.63, 0, 347.63],
      // PRJ-RET-OFF-FF: positive fixed-fee 50% -> 60% of $20,000 = $2,000, retainer=$0, due=$2,000
      ["PRJ-RET-OFF-FF", 2000, 0, 2000, 0, 2000],
      ["PRJ-RET-CREDIT", -2500, 0, -2500, 0, -2500]
    ];

    for (const [projectId, subtotal, tax, total, retainer, due] of cases) {
      const res = engine.draftInvoice({
        project_id: projectId,
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;
      expect(res.data.invoice.subtotal).toBe(subtotal);
      expect(res.data.invoice.tax).toBe(tax);
      expect(res.data.invoice.total).toBe(total);
      expect(res.data.invoice).toHaveProperty("retainer_applied", retainer);
      expect(res.data.invoice.amount_due).toBe(due);
      expect(verifyInvoiceReconciliation(res.data.invoice)).toBe(true);
    }
  });
});
