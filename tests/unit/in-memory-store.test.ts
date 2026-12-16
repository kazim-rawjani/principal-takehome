import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { err, ok } from "../../src/domain/errors.js";
import type { Invoice, WorkspaceData } from "../../src/domain/types.js";
import { InMemoryInvoicingStore } from "../../src/store/in-memory-store.js";

const FIXTURE_PATH = resolve(process.cwd(), "fixture.json");
const FIXTURE_DATA = JSON.parse(readFileSync(FIXTURE_PATH, "utf-8")) as WorkspaceData;

function makeDraft(id: string, projectId: string): Invoice {
  return {
    id,
    project_id: projectId,
    client_id: "CL-100",
    status: "draft",
    invoice_date: "2026-04-14",
    billing_period: { start_date: "2026-04-01", end_date: "2026-04-14" },
    currency: "USD",
    lines: [],
    subtotal: 0,
    tax: 0,
    total: 0,
    retainer_applied: 0,
    amount_due: 0,
    payments: []
  };
}

describe("domain error helpers (ok / err)", () => {
  it("constructs typed success and error ServiceResult envelopes", () => {
    expect(ok({ value: 42 })).toEqual({ ok: true, data: { value: 42 } });
    expect(err("PROJECT_NOT_FOUND", "Missing project")).toEqual({
      ok: false,
      error: { code: "PROJECT_NOT_FOUND", message: "Missing project" }
    });
    expect(
      err("INVALID_DATE", "Bad date", { field: "start_date" })
    ).toEqual({
      ok: false,
      error: {
        code: "INVALID_DATE",
        message: "Bad date",
        details: { field: "start_date" }
      }
    });
  });
});

describe("InMemoryInvoicingStore", () => {
  it("loads root fixture.json and exposes metadata, tax, clients, employees, projects, entries", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const store = result.data;
    expect(store.getMeta()).toEqual({ today: "2026-04-14", currency: "USD" });
    expect(store.getTaxConfig()).toEqual({
      rate_pct: 8.25,
      applies_to: ["expense"],
      note: "Labor is not taxable in this jurisdiction. Reimbursable expenses are."
    });
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(500);
    expect(store.getClientById("UNKNOWN")).toBeUndefined();
    expect(store.getProjectById("PRJ-A")?.contract_type).toBe("hourly");
    expect(store.getProjectById("PRJ-B")?.contract_type).toBe("fixed_fee");
    expect(store.getEmployeeById("EMP-1")?.bill_rate).toBe(150);
    expect(store.getTimeEntriesByProject("PRJ-A")).toHaveLength(10);
    expect(store.getExpensesByProject("PRJ-A")).toHaveLength(4);
    expect(store.getInvoiceById("INV-1041")?.status).toBe("posted");
  });

  it("supports multi-client workspaces via `clients[]`", () => {
    const multiClient: WorkspaceData = {
      ...structuredClone(FIXTURE_DATA),
      client: undefined,
      clients: [
        { id: "CLI-01", name: "Client 1", retainer_balance: 500, retainer_auto_apply: true },
        { id: "CLI-02", name: "Client 2", retainer_balance: 250, retainer_auto_apply: false }
      ]
    };
    const result = InMemoryInvoicingStore.fromWorkspaceData(multiClient);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.getClientById("CLI-01")?.name).toBe("Client 1");
    expect(result.data.getClientById("CLI-02")?.retainer_auto_apply).toBe(false);
  });

  it("defaults omitted client.retainer_balance to 0 while still rejecting invalid non-numeric values", () => {
    const omittedBalance = structuredClone(FIXTURE_DATA);
    delete omittedBalance.client!.retainer_balance;
    const okRes = InMemoryInvoicingStore.fromWorkspaceData(omittedBalance);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.getClientById("CL-100")?.retainer_balance).toBe(0);
    }

    const stringBalance = structuredClone(FIXTURE_DATA);
    (stringBalance.client as { retainer_balance: unknown }).retainer_balance = "500";
    const errRes = InMemoryInvoicingStore.fromWorkspaceData(stringBalance);
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.error.code).toBe("INVALID_WORKSPACE_DATA");
    }
  });

  it("rejects malformed workspace payloads with INVALID_WORKSPACE_DATA", () => {
    const missingClient = { ...structuredClone(FIXTURE_DATA), client: undefined, clients: [] };
    const r1 = InMemoryInvoicingStore.fromWorkspaceData(missingClient);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error.code).toBe("INVALID_WORKSPACE_DATA");

    const badMeta = structuredClone(FIXTURE_DATA);
    badMeta.meta.today = "2026-02-30";
    const r2 = InMemoryInvoicingStore.fromWorkspaceData(badMeta);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.code).toBe("INVALID_WORKSPACE_DATA");

    const negativeRetainer = structuredClone(FIXTURE_DATA);
    negativeRetainer.client!.retainer_balance = -10;
    const r3 = InMemoryInvoicingStore.fromWorkspaceData(negativeRetainer);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error.code).toBe("INVALID_WORKSPACE_DATA");

    const badTaxCategory = structuredClone(FIXTURE_DATA);
    (badTaxCategory.tax.applies_to as string[]).push("shipping");
    const r4 = InMemoryInvoicingStore.fromWorkspaceData(badTaxCategory);
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.error.code).toBe("INVALID_WORKSPACE_DATA");

    const badBillMaxAppliesTo = structuredClone(FIXTURE_DATA);
    const prjA = badBillMaxAppliesTo.projects.find((p) => p.id === "PRJ-A")!;
    if (prjA.contract_type === "hourly" && prjA.bill_max) {
      (prjA.bill_max as { applies_to: string }).applies_to = "all";
    }
    const r5 = InMemoryInvoicingStore.fromWorkspaceData(badBillMaxAppliesTo);
    expect(r5.ok).toBe(false);
    if (!r5.ok) expect(r5.error.code).toBe("INVALID_WORKSPACE_DATA");

    const badTeStatus = structuredClone(FIXTURE_DATA);
    (badTeStatus.time_entries[0] as { status: string }).status = "pending";
    const r6 = InMemoryInvoicingStore.fromWorkspaceData(badTeStatus);
    expect(r6.ok).toBe(false);
    if (!r6.ok) expect(r6.error.code).toBe("INVALID_WORKSPACE_DATA");

    const badExStatus = structuredClone(FIXTURE_DATA);
    (badExStatus.expenses[0] as { status: string }).status = "archived";
    const r7 = InMemoryInvoicingStore.fromWorkspaceData(badExStatus);
    expect(r7.ok).toBe(false);
    if (!r7.ok) expect(r7.error.code).toBe("INVALID_WORKSPACE_DATA");
  });

  it("rejects conflicting identities, incomplete invoices, and unsafe fixed-fee balances", () => {
    const conflictingClient = structuredClone(FIXTURE_DATA);
    conflictingClient.clients = [
      {
        id: "CL-100",
        name: "Other Client",
        retainer_balance: 0,
        retainer_auto_apply: false
      }
    ];
    const clientResult = InMemoryInvoicingStore.fromWorkspaceData(conflictingClient);
    expect(clientResult.ok).toBe(false);
    if (!clientResult.ok) {
      expect(clientResult.error.message).toContain("conflicting");
      expect(clientResult.error.message).not.toContain("Other Client");
    }

    const identicalClient = structuredClone(FIXTURE_DATA);
    identicalClient.clients = [structuredClone(FIXTURE_DATA.client!)];
    const identicalResult = InMemoryInvoicingStore.fromWorkspaceData(identicalClient);
    expect(identicalResult.ok).toBe(true);
    if (identicalResult.ok) {
      expect(identicalResult.data.getClientById("CL-100")?.retainer_auto_apply).toBe(true);
    }

    const leakedEmployee = structuredClone(FIXTURE_DATA);
    const employee = leakedEmployee.employees[0] as { bill_rate: number; ssn?: string };
    employee.bill_rate = -1;
    employee.ssn = "123-45-6789";
    const employeeResult = InMemoryInvoicingStore.fromWorkspaceData(leakedEmployee);
    expect(employeeResult.ok).toBe(false);
    if (!employeeResult.ok) {
      expect(employeeResult.error.message).toContain("EMP-1");
      expect(employeeResult.error.message).not.toContain("123-45-6789");
      expect(employeeResult.error.message).not.toContain("{");
    }

    const duplicateProject = structuredClone(FIXTURE_DATA);
    duplicateProject.projects.push(structuredClone(duplicateProject.projects[0]!));
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicateProject).ok).toBe(false);

    const missingProjectId = structuredClone(FIXTURE_DATA);
    delete (missingProjectId.time_entries[0] as { project_id?: string }).project_id;
    expect(InMemoryInvoicingStore.fromWorkspaceData(missingProjectId).ok).toBe(false);

    const duplicateTime = structuredClone(FIXTURE_DATA);
    duplicateTime.time_entries.push(structuredClone(duplicateTime.time_entries[0]!));
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicateTime).ok).toBe(false);

    const missingCategory = structuredClone(FIXTURE_DATA);
    delete (missingCategory.expenses[0] as { category?: string }).category;
    expect(InMemoryInvoicingStore.fromWorkspaceData(missingCategory).ok).toBe(false);

    const duplicateExpense = structuredClone(FIXTURE_DATA);
    duplicateExpense.expenses.push(structuredClone(duplicateExpense.expenses[0]!));
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicateExpense).ok).toBe(false);

    const nullInvoice = structuredClone(FIXTURE_DATA);
    nullInvoice.invoices = [null as unknown as Invoice];
    expect(InMemoryInvoicingStore.fromWorkspaceData(nullInvoice).ok).toBe(false);

    const invoicesNotArray = structuredClone(FIXTURE_DATA) as WorkspaceData & {
      invoices: unknown;
    };
    invoicesNotArray.invoices = { id: "INV-1" };
    expect(InMemoryInvoicingStore.fromWorkspaceData(invoicesNotArray).ok).toBe(false);

    const incompleteDraft = structuredClone(FIXTURE_DATA);
    incompleteDraft.invoices = [
      {
        id: "INV-9",
        status: "draft",
        project_id: "PRJ-A",
        client_id: "CL-100",
        invoice_date: "2026-04-14"
      } as Invoice
    ];
    expect(InMemoryInvoicingStore.fromWorkspaceData(incompleteDraft).ok).toBe(false);

    const negativeBilled = structuredClone(FIXTURE_DATA);
    const fixedFee = negativeBilled.projects.find((project) => project.id === "PRJ-B");
    if (fixedFee && fixedFee.contract_type === "fixed_fee") {
      fixedFee.billed_to_date = -2500;
    }
    expect(InMemoryInvoicingStore.fromWorkspaceData(negativeBilled).ok).toBe(false);

    const mismatchedBilled = structuredClone(FIXTURE_DATA);
    const mismatched = mismatchedBilled.projects.find((project) => project.id === "PRJ-B");
    if (mismatched && mismatched.contract_type === "fixed_fee") {
      mismatched.billed_to_date = 29000;
    }
    const mismatchedResult = InMemoryInvoicingStore.fromWorkspaceData(mismatchedBilled);
    expect(mismatchedResult.ok).toBe(false);
    if (!mismatchedResult.ok) {
      expect(mismatchedResult.error.message).toContain("billed_to_date");
    }
  });

  it("allocates distinct invoice ids above Number.MAX_SAFE_INTEGER", () => {
    const data = structuredClone(FIXTURE_DATA);
    data.invoices![0]!.id = "INV-9007199254740993";
    const result = InMemoryInvoicingStore.fromWorkspaceData(data);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.allocateNextInvoiceId()).toBe("INV-9007199254740994");
    expect(result.data.allocateNextInvoiceId()).toBe("INV-9007199254740995");
  });

  it("allocates sequential invoice IDs starting after the highest existing INV-<N>", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    if (!result.ok) throw new Error("expected ok");
    const store = result.data;

    expect(store.allocateNextInvoiceId()).toBe("INV-1042");
    expect(store.allocateNextInvoiceId()).toBe("INV-1043");
  });

  it("replaces an existing open draft for the same project and excludes posted invoices from listDraftInvoices", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    if (!result.ok) throw new Error("expected ok");
    const store = result.data;

    const first = makeDraft(store.allocateNextInvoiceId(), "PRJ-A");
    expect(store.saveOrReplaceProjectDraft(first)).toEqual({ replacedDraftId: null });
    expect(store.listDraftInvoices()).toHaveLength(1);

    const second = makeDraft(store.allocateNextInvoiceId(), "PRJ-B");
    expect(store.saveOrReplaceProjectDraft(second)).toEqual({ replacedDraftId: null });
    expect(store.listDraftInvoices().map((d) => d.id)).toEqual(["INV-1042", "INV-1043"]);
    expect(store.listDraftInvoices("PRJ-A").map((d) => d.id)).toEqual(["INV-1042"]);

    const replacement = makeDraft(store.allocateNextInvoiceId(), "PRJ-A");
    expect(store.saveOrReplaceProjectDraft(replacement)).toEqual({
      replacedDraftId: "INV-1042"
    });
    expect(store.getInvoiceById("INV-1042")).toBeUndefined();
    expect(store.listDraftInvoices("PRJ-A").map((d) => d.id)).toEqual(["INV-1044"]);
    expect(store.getInvoiceById("INV-1041")?.status).toBe("posted");
  });

  it("defensively clones returned values and exposes snapshot & controlled test mutators", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    if (!result.ok) throw new Error("expected ok");
    const store = result.data;

    const client = store.getClientById("CL-100")!;
    client.retainer_balance = 999999;
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(500);

    expect(store.setClientRetainerBalance("CL-100", 125)).toBe(true);
    expect(store.setClientRetainerBalance("CL-100", -5)).toBe(false);
    expect(store.setClientRetainerBalance("NOPE", 100)).toBe(false);
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(125);

    store.markEntriesBilled(["TE-0401", "EX-0401"], "INV-9999");
    const snap = store.getStateSnapshot();
    expect(snap.time_entries.find((t) => t.id === "TE-0401")?.status).toBe("billed");
    expect(snap.expenses.find((e) => e.id === "EX-0401")?.invoice_id).toBe("INV-9999");
    expect(snap.journal_entries).toHaveLength(2);
  });

  it("loads and exposes accounting_periods, chart_of_accounts, and journal_entries with defensive cloning", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const store = result.data;

    expect(store.getAccountingPeriods()).toHaveLength(2);
    expect(store.findAccountingPeriodForDate("2026-03-18")?.status).toBe("closed");
    expect(store.findAccountingPeriodForDate("2026-04-01")?.status).toBe("open");
    expect(store.findAccountingPeriodForDate("2026-04-30")?.status).toBe("open");
    expect(store.findAccountingPeriodForDate("2026-05-01")).toBeUndefined();

    expect(store.getChartOfAccounts()).toHaveLength(9);
    expect(store.getAccountByNumber("2300")?.name).toBe("Unapplied Client Credits");
    expect(store.getAccountByNumber("9999")).toBeUndefined();

    expect(store.listJournalEntries()).toHaveLength(2);
    expect(store.listJournalEntries("INV-1041")).toHaveLength(2);
    expect(store.listJournalEntries("INV-9999")).toEqual([]);
    expect(store.hasJournalEntryId("JE-1041-1")).toBe(true);
    expect(store.hasJournalEntryId("JE-1042-1")).toBe(false);

    // Defensive cloning check
    const periods = store.getAccountingPeriods();
    periods[0]!.status = "open";
    expect(store.findAccountingPeriodForDate("2026-03-18")?.status).toBe("closed");
  });

  it("preserves backward compatibility when accounting_periods, chart_of_accounts, and journal_entries are omitted", () => {
    const minimal = structuredClone(FIXTURE_DATA);
    delete minimal.accounting_periods;
    delete minimal.chart_of_accounts;
    delete minimal.journal_entries;

    const result = InMemoryInvoicingStore.fromWorkspaceData(minimal);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.getAccountingPeriods()).toEqual([]);
    expect(result.data.getChartOfAccounts()).toEqual([]);
    expect(result.data.listJournalEntries()).toEqual([]);
  });

  it("validates accounting_periods, chart_of_accounts, and journal_entries on workspace load", () => {
    const overlappingPeriods = structuredClone(FIXTURE_DATA);
    overlappingPeriods.accounting_periods = [
      { period: "2026-03", start: "2026-03-01", end: "2026-04-05", status: "closed" },
      { period: "2026-04", start: "2026-04-01", end: "2026-04-30", status: "open" }
    ];
    expect(InMemoryInvoicingStore.fromWorkspaceData(overlappingPeriods).ok).toBe(false);

    const duplicatePeriod = structuredClone(FIXTURE_DATA);
    duplicatePeriod.accounting_periods = [
      { period: "2026-04", start: "2026-04-01", end: "2026-04-15", status: "open" },
      { period: "2026-04", start: "2026-04-16", end: "2026-04-30", status: "open" }
    ];
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicatePeriod).ok).toBe(false);

    const duplicateAccount = structuredClone(FIXTURE_DATA);
    duplicateAccount.chart_of_accounts!.push({
      number: "1200",
      name: "Duplicate AR",
      type: "asset"
    });
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicateAccount).ok).toBe(false);

    const unbalancedJournal = structuredClone(FIXTURE_DATA);
    unbalancedJournal.journal_entries![0]!.lines[0]!.debit = 1059.55;
    expect(InMemoryInvoicingStore.fromWorkspaceData(unbalancedJournal).ok).toBe(false);

    const duplicateJournalId = structuredClone(FIXTURE_DATA);
    duplicateJournalId.journal_entries!.push(
      structuredClone(duplicateJournalId.journal_entries![0]!)
    );
    expect(InMemoryInvoicingStore.fromWorkspaceData(duplicateJournalId).ok).toBe(false);

    const unknownJournalAccount = structuredClone(FIXTURE_DATA);
    unknownJournalAccount.journal_entries![0]!.lines[0]!.account = "9999";
    const unknownAcctRes = InMemoryInvoicingStore.fromWorkspaceData(unknownJournalAccount);
    expect(unknownAcctRes.ok).toBe(false);
    if (!unknownAcctRes.ok) {
      expect(unknownAcctRes.error.code).toBe("INVALID_WORKSPACE_DATA");
    }

    const subCentJournal = structuredClone(FIXTURE_DATA);
    subCentJournal.journal_entries![1]!.lines[0]!.debit = 200.005;
    subCentJournal.journal_entries![1]!.lines[1]!.credit = 200.005;
    expect(InMemoryInvoicingStore.fromWorkspaceData(subCentJournal).ok).toBe(false);
  });

  it("commits posted invoices atomically via commitPostedInvoice and aborts with zero mutation on precondition failure", () => {
    const result = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
    if (!result.ok) throw new Error("expected ok");
    const store = result.data;

    const draft = makeDraft(store.allocateNextInvoiceId(), "PRJ-A");
    store.saveOrReplaceProjectDraft(draft);

    // Atomic abort on duplicate journal entry ID: nothing should change
    const beforeFail = store.getStateSnapshot();
    expect(() =>
      store.commitPostedInvoice({
        postedInvoice: { ...draft, status: "posted" },
        journalEntries: [
          {
            id: "JE-1041-1",
            date: "2026-04-14",
            source: draft.id,
            memo: "Duplicate JE",
            lines: [
              { account: "1200", debit: 50, credit: 0 },
              { account: "4000", debit: 0, credit: 50 }
            ]
          }
        ],
        billedTimeEntryIds: ["TE-0401"],
        billedExpenseIds: ["EX-0401"],
        clientId: "CL-100",
        newClientRetainerBalance: 450,
        hourlyProjectUpdate: {
          projectId: "PRJ-A",
          newLaborBilledToDate: 9450,
          historyEntry: { invoice_id: draft.id, labor: 50 }
        }
      })
    ).toThrow(/duplicate journal entry/i);
    expect(store.getStateSnapshot()).toEqual(beforeFail);

    // Valid atomic commit updates invoice, journals, source entries, project, and client together
    store.commitPostedInvoice({
      postedInvoice: { ...draft, status: "posted" },
      journalEntries: [
        {
          id: "JE-1042-1",
          date: "2026-04-14",
          source: draft.id,
          memo: `Post invoice ${draft.id}`,
          lines: [
            { account: "1200", debit: 94, credit: 0 },
            { account: "4000", debit: 0, credit: 50 },
            { account: "4100", debit: 0, credit: 44 }
          ]
        }
      ],
      billedTimeEntryIds: ["TE-0401"],
      billedExpenseIds: ["EX-0401"],
      clientId: "CL-100",
      newClientRetainerBalance: 406,
      hourlyProjectUpdate: {
        projectId: "PRJ-A",
        newLaborBilledToDate: 9450,
        historyEntry: { invoice_id: draft.id, labor: 50 }
      }
    });

    expect(store.getInvoiceById(draft.id)?.status).toBe("posted");
    expect(store.listDraftInvoices()).toEqual([]);
    expect(store.listJournalEntries(draft.id)).toHaveLength(1);
    expect(store.hasJournalEntryId("JE-1042-1")).toBe(true);
    expect(store.getClientById("CL-100")?.retainer_balance).toBe(406);
    const prjA = store.getProjectById("PRJ-A");
    expect(prjA?.contract_type === "hourly" && prjA.labor_billed_to_date).toBe(9450);
    expect(
      store.getTimeEntriesByProject("PRJ-A").find((t) => t.id === "TE-0401")
    ).toMatchObject({ status: "billed", invoice_id: draft.id });
    expect(
      store.getExpensesByProject("PRJ-A").find((e) => e.id === "EX-0401")
    ).toMatchObject({ status: "billed", invoice_id: draft.id });
  });
});
