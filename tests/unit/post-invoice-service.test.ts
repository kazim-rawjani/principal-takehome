import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceData } from "../../src/domain/types.js";
import { DraftInvoiceService } from "../../src/services/draft-invoice-service.js";
import { PostInvoiceService } from "../../src/services/post-invoice-service.js";
import { InMemoryInvoicingStore } from "../../src/store/in-memory-store.js";

const FIXTURE_DATA = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixture.json"), "utf-8")
) as WorkspaceData;

function setupServices(data: WorkspaceData = FIXTURE_DATA) {
  const storeRes = InMemoryInvoicingStore.fromWorkspaceData(structuredClone(data));
  if (!storeRes.ok) {
    throw new Error(`Fixture failed to load: ${storeRes.error.message}`);
  }
  const store = storeRes.data;
  const draftService = new DraftInvoiceService(store);
  const postService = new PostInvoiceService(store, draftService);
  return { store, draftService, postService };
}

describe("PostInvoiceService — hourly & fixed-fee posting", () => {
  it("posts hourly PRJ-A draft with balanced JE-1042-1 & JE-1042-2 and updates all balances atomically", () => {
    const { store, draftService, postService } = setupServices();

    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    expect(draftRes.ok && draftRes.data.outcome === "drafted").toBe(true);
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") return;
    const draft = draftRes.data.invoice;

    const postRes = postService.postInvoice({ invoice_id: draft.id });
    expect(postRes.ok).toBe(true);
    if (!postRes.ok) return;

    const { invoice, journal_entries } = postRes.data;
    expect(invoice.status).toBe("posted");
    expect(invoice.invoice_date).toBe("2026-04-14");
    expect(invoice.subtotal).toBe(draft.subtotal);
    expect(invoice.tax).toBe(draft.tax);
    expect(invoice.total).toBe(draft.total);
    expect(invoice.retainer_applied).toBe(draft.retainer_applied);
    expect(invoice.amount_due).toBe(draft.amount_due);
    expect(invoice.lines).toEqual(draft.lines);

    expect(journal_entries).toHaveLength(2);
    expect(journal_entries[0]!.id).toBe("JE-1042-1");
    expect(journal_entries[1]!.id).toBe("JE-1042-2");

    // Removed from open drafts
    const draftsAfter = draftService.listDrafts();
    expect(draftsAfter.ok && draftsAfter.data.drafts).toEqual([]);

    // Source entries marked billed with INV-1042
    const aprilTime = store
      .getTimeEntriesByProject("PRJ-A")
      .filter((t) => t.date >= "2026-04-01");
    expect(aprilTime).toHaveLength(8);
    expect(aprilTime.every((t) => t.status === "billed" && t.invoice_id === "INV-1042")).toBe(true);

    const aprilExp = store
      .getExpensesByProject("PRJ-A")
      .filter((e) => e.date >= "2026-04-01");
    expect(aprilExp).toHaveLength(3);
    expect(aprilExp.every((e) => e.status === "billed" && e.invoice_id === "INV-1042")).toBe(true);

    // Project labor_billed_to_date increased by net labor ($600.00) and history appended
    const prjA = store.getProjectById("PRJ-A");
    expect(prjA?.contract_type).toBe("hourly");
    if (prjA?.contract_type === "hourly") {
      expect(prjA.labor_billed_to_date).toBe(10000);
      expect(prjA.billed_history?.at(-1)).toEqual({ invoice_id: "INV-1042", labor: 600 });
    }

    // Client retainer balance deducted from $500.00 to $0.00
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(0);
  });

  it("posts hourly invoice with retainer_auto_apply = false without creating JE-2 or deducting retainer", () => {
    const data = structuredClone(FIXTURE_DATA);
    data.client!.retainer_auto_apply = false;
    const { store, draftService, postService } = setupServices(data);

    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");

    const postRes = postService.postInvoice({ invoice_id: draftRes.data.invoice.id });
    expect(postRes.ok).toBe(true);
    if (!postRes.ok) return;

    expect(postRes.data.invoice.retainer_applied).toBe(0);
    expect(postRes.data.invoice.amount_due).toBe(876.25);
    expect(postRes.data.journal_entries).toHaveLength(1);
    expect(postRes.data.journal_entries[0]!.id).toBe("JE-1042-1");
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(500);
  });

  it("posts fixed-fee PRJ-B downward credit (Dr 4000 / Cr 2300) and updates percent_complete_billed & billed_to_date", () => {
    const { store, draftService, postService } = setupServices();

    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");

    const postRes = postService.postInvoice({ invoice_id: draftRes.data.invoice.id });
    expect(postRes.ok).toBe(true);
    if (!postRes.ok) return;

    expect(postRes.data.invoice.status).toBe("posted");
    expect(postRes.data.invoice.total).toBe(-2500);
    expect(postRes.data.invoice.retainer_applied).toBe(0);
    expect(postRes.data.journal_entries).toEqual([
      {
        id: "JE-1042-1",
        date: "2026-04-14",
        source: "INV-1042",
        memo: "Post invoice INV-1042",
        lines: [
          { account: "4000", debit: 2500, credit: 0 },
          { account: "2300", debit: 0, credit: 2500 }
        ]
      }
    ]);

    const prjB = store.getProjectById("PRJ-B");
    expect(prjB?.contract_type).toBe("fixed_fee");
    if (prjB?.contract_type === "fixed_fee") {
      expect(prjB.percent_complete_billed).toBe(55);
      expect(prjB.billed_to_date).toBe(27500);
    }
    // Client retainer balance untouched by credit invoice
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(500);
  });

  it("posts fixed-fee positive progress with retainer and marks fixed-fee expenses billed", () => {
    const data = structuredClone(FIXTURE_DATA);
    const prjB = data.projects.find((p) => p.id === "PRJ-B")!;
    if (prjB.contract_type === "fixed_fee") {
      prjB.percent_complete_current = 75;
    }
    data.expenses.push({
      id: "EX-B-1",
      date: "2026-04-10",
      project_id: "PRJ-B",
      category: "printing",
      cost: 100,
      markup_pct: 10,
      status: "unbilled"
    });
    const { store, draftService, postService } = setupServices(data);

    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");

    const postRes = postService.postInvoice({ invoice_id: draftRes.data.invoice.id });
    expect(postRes.ok).toBe(true);
    if (!postRes.ok) return;

    expect(postRes.data.invoice.total).toBe(7619.08);
    expect(postRes.data.invoice.retainer_applied).toBe(500);
    expect(postRes.data.invoice.amount_due).toBe(7119.08);
    expect(postRes.data.journal_entries).toHaveLength(2);
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(0);
    expect(
      store.getExpensesByProject("PRJ-B").find((e) => e.id === "EX-B-1")
    ).toMatchObject({ status: "billed", invoice_id: draftRes.data.invoice.id });

    const updatedB = store.getProjectById("PRJ-B");
    if (updatedB?.contract_type === "fixed_fee") {
      expect(updatedB.percent_complete_billed).toBe(75);
      expect(updatedB.billed_to_date).toBe(37500);
    }
  });
});

describe("PostInvoiceService — period guards, boundary overrides & atomicity", () => {
  it("accepts open-period boundary posting_date overrides (2026-04-01 and 2026-04-30) and updates invoice_date and je.date", () => {
    for (const boundaryDate of ["2026-04-01", "2026-04-30"]) {
      const { draftService, postService } = setupServices();
      const draftRes = draftService.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14",
        invoice_date: "2026-04-14"
      });
      if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");

      const postRes = postService.postInvoice({
        invoice_id: draftRes.data.invoice.id,
        posting_date: boundaryDate
      });
      expect(postRes.ok).toBe(true);
      if (!postRes.ok) continue;

      expect(postRes.data.invoice.invoice_date).toBe(boundaryDate);
      expect(postRes.data.journal_entries.every((je) => je.date === boundaryDate)).toBe(true);
    }
  });

  it("rejects closed March boundary/mid dates, unconfigured periods, invalid dates, non-drafts, missing invoices, empty drafts, missing accounts, and JE conflicts with ZERO mutations", () => {
    const { store, draftService, postService } = setupServices();

    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");
    const draftId = draftRes.data.invoice.id;

    // Closed accounting period: start, mid, and end of March 2026
    for (const closedDate of ["2026-03-01", "2026-03-18", "2026-03-31"]) {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: draftId, posting_date: closedDate });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("ACCOUNTING_PERIOD_CLOSED");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Unconfigured period
    {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: draftId, posting_date: "2026-05-01" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("ACCOUNTING_PERIOD_NOT_FOUND");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Invalid posting_date
    {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: draftId, posting_date: "2026-02-30" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVALID_DATE");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Invalid request input
    {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: "   " });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVALID_INPUT");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Unknown invoice ID
    {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: "INV-9999" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVOICE_NOT_FOUND");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Already posted INV-1041
    {
      const before = store.getStateSnapshot();
      const res = postService.postInvoice({ invoice_id: "INV-1041" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVOICE_NOT_DRAFT");
      expect(store.getStateSnapshot()).toEqual(before);
    }

    // Draft whose entries all became billed elsewhere → EMPTY_DRAFT
    {
      const { store: s2, draftService: d2, postService: p2 } = setupServices();
      const dr2 = d2.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!dr2.ok || dr2.data.outcome !== "drafted") throw new Error("expected draft");
      s2.markEntriesBilled(
        [
          "TE-0401", "TE-0402", "TE-0403", "TE-0404",
          "TE-0405", "TE-0406", "TE-0407", "TE-0408",
          "EX-0401", "EX-0402", "EX-0403"
        ],
        "INV-EXT"
      );
      const before = s2.getStateSnapshot();
      const res = p2.postInvoice({ invoice_id: dr2.data.invoice.id });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("EMPTY_DRAFT");
      expect(s2.getStateSnapshot()).toEqual(before);
    }

    // Missing required chart-of-accounts entry (4900 removed when Bill Max overage applies)
    {
      const missingAcctData = structuredClone(FIXTURE_DATA);
      missingAcctData.chart_of_accounts = missingAcctData.chart_of_accounts!.filter(
        (a) => a.number !== "4900"
      );
      const { store: s3, draftService: d3, postService: p3 } = setupServices(missingAcctData);
      const dr3 = d3.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!dr3.ok || dr3.data.outcome !== "drafted") throw new Error("expected draft");
      const before = s3.getStateSnapshot();
      const res = p3.postInvoice({ invoice_id: dr3.data.invoice.id });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("ACCOUNT_NOT_FOUND");
      expect(s3.getStateSnapshot()).toEqual(before);
    }

    // Pre-existing conflicting JE ID
    {
      const conflictData = structuredClone(FIXTURE_DATA);
      conflictData.journal_entries!.push({
        id: "JE-1042-1",
        date: "2026-04-01",
        source: "INV-1041",
        memo: "Pre-existing colliding ID",
        lines: [
          { account: "1200", debit: 10, credit: 0 },
          { account: "4000", debit: 0, credit: 10 }
        ]
      });
      const { store: s4, draftService: d4, postService: p4 } = setupServices(conflictData);
      const dr4 = d4.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!dr4.ok || dr4.data.outcome !== "drafted") throw new Error("expected draft");
      const before = s4.getStateSnapshot();
      const res = p4.postInvoice({ invoice_id: dr4.data.invoice.id });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("JOURNAL_ENTRY_CONFLICT");
      expect(s4.getStateSnapshot()).toEqual(before);
    }

    // Duplicate posting of freshly posted invoice
    const firstPost = postService.postInvoice({ invoice_id: draftId });
    expect(firstPost.ok).toBe(true);
    const afterFirst = store.getStateSnapshot();
    const secondPost = postService.postInvoice({ invoice_id: draftId });
    expect(secondPost.ok).toBe(false);
    if (!secondPost.ok) expect(secondPost.error.code).toBe("INVOICE_NOT_DRAFT");
    expect(store.getStateSnapshot()).toEqual(afterFirst);

    // Draft whose own default invoice_date falls in closed March period (posting_date omitted)
    {
      const { store: s5, draftService: d5, postService: p5 } = setupServices();
      const closedDefaultDraft = d5.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14",
        invoice_date: "2026-03-20"
      });
      if (!closedDefaultDraft.ok || closedDefaultDraft.data.outcome !== "drafted") {
        throw new Error("expected draft with March invoice_date");
      }
      const before = s5.getStateSnapshot();
      const res = p5.postInvoice({ invoice_id: closedDefaultDraft.data.invoice.id });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("ACCOUNTING_PERIOD_CLOSED");
      expect(s5.getStateSnapshot()).toEqual(before);
    }

    // Voided invoice cannot be posted (atomic INVOICE_NOT_DRAFT) and returns frozen snapshot via getInvoice
    {
      const voidedData = structuredClone(FIXTURE_DATA);
      const voidedInvoice = structuredClone(voidedData.invoices![0]!);
      voidedInvoice.id = "INV-1040";
      voidedInvoice.status = "voided";
      voidedData.invoices!.push(voidedInvoice);

      const { store: s6, postService: p6 } = setupServices(voidedData);
      const before = s6.getStateSnapshot();
      const res = p6.postInvoice({ invoice_id: "INV-1040" });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVOICE_NOT_DRAFT");
      expect(s6.getStateSnapshot()).toEqual(before);

      s6.setClientRetainerBalance("CL-100", 999);
      const fetchedVoided = p6.getInvoice({ invoice_id: "INV-1040" });
      expect(fetchedVoided.ok).toBe(true);
      if (fetchedVoided.ok) {
        expect(fetchedVoided.data.invoice).toEqual(voidedInvoice);
      }
    }
  });
});

describe("PostInvoiceService — getInvoice & listJournalEntries", () => {
  it("retrieves frozen posted snapshots immutably and recalculates draft lookups live to match getDraft", () => {
    const { store, draftService, postService } = setupServices();

    // Existing posted INV-1041
    const existingRes = postService.getInvoice({ invoice_id: "INV-1041" });
    expect(existingRes.ok).toBe(true);
    if (!existingRes.ok) return;
    expect(existingRes.data.invoice.status).toBe("posted");
    expect(existingRes.data.invoice.total).toBe(1059.54);

    // Draft lookup via getInvoice dynamically reflects live retainer changes (matches getDraft)
    const draftRes = draftService.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!draftRes.ok || draftRes.data.outcome !== "drafted") throw new Error("expected draft");

    store.setClientRetainerBalance("CL-100", 125);
    const liveFromGetInvoice = postService.getInvoice({ invoice_id: "INV-1042" });
    const liveFromGetDraft = draftService.getDraft({ invoice_id: "INV-1042" });
    expect(liveFromGetInvoice.ok && liveFromGetDraft.ok).toBe(true);
    if (liveFromGetInvoice.ok && liveFromGetDraft.ok) {
      expect(liveFromGetInvoice.data.invoice).toEqual(liveFromGetDraft.data.invoice);
      expect(liveFromGetInvoice.data.invoice.retainer_applied).toBe(125);
      expect(liveFromGetInvoice.data.invoice.amount_due).toBe(751.25);
    }

    // Post INV-1042, then mutate client retainer and verify posted snapshot stays frozen
    const postRes = postService.postInvoice({ invoice_id: "INV-1042" });
    expect(postRes.ok).toBe(true);
    store.setClientRetainerBalance("CL-100", 999);
    const frozenRes = postService.getInvoice({ invoice_id: "INV-1042" });
    expect(frozenRes.ok).toBe(true);
    if (frozenRes.ok) {
      expect(frozenRes.data.invoice.status).toBe("posted");
      expect(frozenRes.data.invoice.retainer_applied).toBe(125);
      expect(frozenRes.data.invoice.amount_due).toBe(751.25);
    }

    // Error handling
    const missing = postService.getInvoice({ invoice_id: "INV-9999" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("INVOICE_NOT_FOUND");

    const badReq = postService.getInvoice({ invoice_id: "" });
    expect(badReq.ok).toBe(false);
    if (!badReq.ok) expect(badReq.error.code).toBe("INVALID_INPUT");
  });

  it("lists all journal entries or filters deterministically by source invoice ID", () => {
    const { draftService, postService } = setupServices();

    const dA = draftService.draftInvoice({
      project_id: "PRJ-A",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    const dB = draftService.draftInvoice({
      project_id: "PRJ-B",
      start_date: "2026-04-01",
      end_date: "2026-04-14"
    });
    if (!dA.ok || dA.data.outcome !== "drafted" || !dB.ok || dB.data.outcome !== "drafted") {
      throw new Error("expected drafts");
    }
    postService.postInvoice({ invoice_id: dA.data.invoice.id });
    postService.postInvoice({ invoice_id: dB.data.invoice.id });

    const all = postService.listJournalEntries();
    expect(all.ok).toBe(true);
    if (all.ok) {
      expect(all.data.journal_entries.map((je) => je.id)).toEqual([
        "JE-1041-1",
        "JE-1041-2",
        "JE-1042-1",
        "JE-1042-2",
        "JE-1043-1"
      ]);
    }

    const onlyA = postService.listJournalEntries({ source: "INV-1042" });
    expect(onlyA.ok && onlyA.data.journal_entries.map((je) => je.id)).toEqual([
      "JE-1042-1",
      "JE-1042-2"
    ]);

    const onlyB = postService.listJournalEntries({ source: "INV-1043" });
    expect(onlyB.ok && onlyB.data.journal_entries.map((je) => je.id)).toEqual([
      "JE-1043-1"
    ]);

    const unmatched = postService.listJournalEntries({ source: "INV-9999" });
    expect(unmatched.ok && unmatched.data.journal_entries).toEqual([]);

    const badFilter = postService.listJournalEntries({ source: "   " });
    expect(badFilter.ok).toBe(false);
    if (!badFilter.ok) expect(badFilter.error.code).toBe("INVALID_INPUT");
  });
});
