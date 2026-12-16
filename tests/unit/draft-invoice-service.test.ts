import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type {
  Client,
  Employee,
  Expense,
  HourlyProject,
  Invoice,
  TaxConfig,
  TimeEntry,
  WorkspaceData
} from "../../src/domain/types.js";
import { amountToCents, sumCents } from "../../src/lib/money.js";
import { DraftInvoiceService } from "../../src/services/draft-invoice-service.js";
import {
  computeInvoiceTax,
  verifyInvoiceReconciliation
} from "../../src/services/line-pricing-service.js";
import { InMemoryInvoicingStore } from "../../src/store/in-memory-store.js";
import type { InvoicingStore } from "../../src/store/invoicing-store.js";

const FIXTURE_DATA = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixture.json"), "utf-8")
) as WorkspaceData;

function createUncappedHourlyWorkspace(): WorkspaceData {
  const data = structuredClone(FIXTURE_DATA);
  const prjA = data.projects.find((p) => p.id === "PRJ-A")!;
  if (prjA.contract_type === "hourly") {
    delete prjA.bill_max;
  }
  data.client!.retainer_auto_apply = false;
  return data;
}

describe("DraftInvoiceService (US1–US5)", () => {
  describe("US1: hourly drafting, validation, replacement, non-mutation", () => {
    it("drafts unbilled hourly time and expenses within inclusive date range with deterministic ordering", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(
        createUncappedHourlyWorkspace()
      );
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const store = storeRes.data;
      const service = new DraftInvoiceService(store);

      const beforeSnapshot = store.getStateSnapshot();

      const result = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });

      expect(result.ok).toBe(true);
      if (!result.ok || result.data.outcome !== "drafted") return;

      const { invoice, replaced_draft_id } = result.data;
      expect(replaced_draft_id).toBeNull();
      expect(invoice.id).toBe("INV-1042");
      expect(invoice.status).toBe("draft");
      expect(invoice.invoice_date).toBe("2026-04-14");
      expect(invoice.currency).toBe("USD");
      expect(invoice.billing_period).toEqual({
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });

      expect(invoice.lines).toHaveLength(11);
      expect(invoice.lines.map((l) => l.source_id)).toEqual([
        "TE-0401",
        "TE-0402",
        "TE-0403",
        "TE-0404",
        "TE-0405",
        "TE-0406",
        "TE-0407",
        "TE-0408",
        "EX-0401",
        "EX-0402",
        "EX-0403"
      ]);
      expect(invoice.subtotal).toBe(1467.7);
      expect(invoice.tax).toBe(21.05);
      expect(invoice.total).toBe(1488.75);
      expect(invoice.retainer_applied).toBe(0);
      expect(invoice.amount_due).toBe(1488.75);

      const afterSnapshot = store.getStateSnapshot();
      expect(afterSnapshot.time_entries).toEqual(beforeSnapshot.time_entries);
      expect(afterSnapshot.expenses).toEqual(beforeSnapshot.expenses);
      expect(afterSnapshot.projects).toEqual(beforeSnapshot.projects);
      expect(afterSnapshot.clients).toEqual(beforeSnapshot.clients);
    });

    it("replaces an existing open draft for the same project and preserves existing draft on no_billable_items", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(
        createUncappedHourlyWorkspace()
      );
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const store = storeRes.data;
      const service = new DraftInvoiceService(store);

      const first = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-03"
      });
      expect(first.ok).toBe(true);
      if (!first.ok || first.data.outcome !== "drafted") return;
      expect(first.data.invoice.id).toBe("INV-1042");

      const empty = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-05-01",
        end_date: "2026-05-14"
      });
      expect(empty.ok).toBe(true);
      if (!empty.ok) return;
      expect(empty.data.outcome).toBe("no_billable_items");
      expect(store.listDraftInvoices("PRJ-A").map((d) => d.id)).toEqual(["INV-1042"]);

      const second = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14",
        invoice_date: "2026-04-15"
      });
      expect(second.ok).toBe(true);
      if (!second.ok || second.data.outcome !== "drafted") return;
      expect(second.data.replaced_draft_id).toBe("INV-1042");
      expect(second.data.invoice.id).toBe("INV-1043");
      expect(second.data.invoice.invoice_date).toBe("2026-04-15");
      expect(store.listDraftInvoices("PRJ-A").map((d) => d.id)).toEqual(["INV-1043"]);
    });

    it("returns structured errors for unknown project, missing client, missing employee, and invalid dates", () => {
      const data = createUncappedHourlyWorkspace();
      data.time_entries.push({
        id: "TE-BAD-EMP",
        date: "2026-06-05",
        project_id: "PRJ-A",
        employee_id: "EMP-999",
        hours: 1,
        description: "Orphan employee",
        status: "unbilled"
      });
      data.projects.push({
        id: "PRJ-ORPHAN-CLIENT",
        name: "Orphan",
        client_id: "CL-999",
        contract_type: "hourly",
        labor_billed_to_date: 0
      });

      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(data);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const badProject = service.draftInvoice({
        project_id: "PRJ-NOPE",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(badProject.ok).toBe(false);
      if (!badProject.ok) expect(badProject.error.code).toBe("PROJECT_NOT_FOUND");

      const badClient = service.draftInvoice({
        project_id: "PRJ-ORPHAN-CLIENT",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(badClient.ok).toBe(false);
      if (!badClient.ok) expect(badClient.error.code).toBe("CLIENT_NOT_FOUND");

      const badEmp = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-06-01",
        end_date: "2026-06-10"
      });
      expect(badEmp.ok).toBe(false);
      if (!badEmp.ok) expect(badEmp.error.code).toBe("EMPLOYEE_NOT_FOUND");

      const badDate = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-02-30",
        end_date: "2026-04-14"
      });
      expect(badDate.ok).toBe(false);
      if (!badDate.ok) expect(badDate.error.code).toBe("INVALID_DATE");

      const badInvoiceDate = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14",
        invoice_date: "2026-04-31"
      });
      expect(badInvoiceDate.ok).toBe(false);
      if (!badInvoiceDate.ok) expect(badInvoiceDate.error.code).toBe("INVALID_DATE");

      const reversedRange = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-14",
        end_date: "2026-04-01"
      });
      expect(reversedRange.ok).toBe(false);
      if (!reversedRange.ok) expect(reversedRange.error.code).toBe("INVALID_DATE_RANGE");
    });
  });

  describe("US2 + US4: PRJ-A Labor Bill Max overage and automatic client retainer", () => {
    it("appends -$612.50 overage adjustment, leaves expenses uncapped, and applies $500 retainer", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;

      const inv = res.data.invoice;
      expect(inv.id).toBe("INV-1042");
      expect(inv.lines).toHaveLength(12);
      expect(inv.lines[8]).toEqual({
        source_id: null,
        kind: "overage_adjustment",
        description: "Bill Max overage adjustment",
        quantity: 1,
        rate: -612.5,
        amount: -612.5,
        taxable: false
      });
      expect(inv.subtotal).toBe(855.2);
      expect(inv.tax).toBe(21.05);
      expect(inv.total).toBe(876.25);
      expect(inv.retainer_applied).toBe(500);
      expect(inv.amount_due).toBe(376.25);
    });

    it("keeps all PRJ-A line, overage, subtotal, tax, and total calculations identical with retainer_applied=0 and amount_due=total when retainer_auto_apply=false (positive or omitted balance)", () => {
      for (const omitBalance of [false, true]) {
        const data = structuredClone(FIXTURE_DATA);
        data.client!.retainer_auto_apply = false;
        if (omitBalance) {
          delete data.client!.retainer_balance;
        }

        const storeRes = InMemoryInvoicingStore.fromWorkspaceData(data);
        expect(storeRes.ok).toBe(true);
        if (!storeRes.ok) return;
        const service = new DraftInvoiceService(storeRes.data);

        const res = service.draftInvoice({
          project_id: "PRJ-A",
          start_date: "2026-04-01",
          end_date: "2026-04-14"
        });
        expect(res.ok).toBe(true);
        if (!res.ok || res.data.outcome !== "drafted") return;

        const inv = res.data.invoice;
        const lineSumCents = sumCents(inv.lines.map((l) => amountToCents(l.amount)));
        expect(inv.lines).toHaveLength(12);
        expect(lineSumCents).toBe(85520n);
        expect(amountToCents(inv.subtotal)).toBe(85520n);
        expect(amountToCents(inv.tax)).toBe(2105n);
        expect(amountToCents(inv.total)).toBe(87625n);
        expect(inv).toHaveProperty("retainer_applied", 0);
        expect(amountToCents(inv.retainer_applied)).toBe(0n);
        expect(amountToCents(inv.amount_due)).toBe(87625n);
        expect(verifyInvoiceReconciliation(inv)).toBe(true);
      }
    });
  });

  describe("US3 + US4: PRJ-B Fixed-Fee credit and retainer exclusion on credit invoices", () => {
    it("drafts PRJ-B downward revision credit (-$2,500.00) with $0 tax and $0 retainer", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-B",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;

      const inv = res.data.invoice;
      expect(inv.lines).toHaveLength(1);
      expect(inv.lines[0]?.kind).toBe("fixed_fee");
      expect(inv.lines[0]?.amount).toBe(-2500);
      expect(inv.lines[0]?.taxable).toBe(false);
      expect(inv.subtotal).toBe(-2500);
      expect(inv.tax).toBe(0);
      expect(inv.total).toBe(-2500);
      expect(inv.retainer_applied).toBe(0);
      expect(inv.amount_due).toBe(-2500);
    });

    it("returns no_billable_items when fixed-fee percent complete is unchanged and no expenses exist", () => {
      const data = structuredClone(FIXTURE_DATA);
      const prjB = data.projects.find((p) => p.id === "PRJ-B")!;
      if (prjB.contract_type === "fixed_fee") {
        prjB.percent_complete_current = 60;
      }
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(data);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-B",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data.outcome).toBe("no_billable_items");
    });
  });

  describe("US5: listDrafts and getDraft with dynamic live recalculation on read", () => {
    it("lists only draft invoices with optional project filter and dynamically recalculates live state", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const store = storeRes.data;
      const service = new DraftInvoiceService(store);

      // Initially empty (posted INV-1041 excluded)
      const emptyList = service.listDrafts();
      expect(emptyList).toEqual({ ok: true, data: { drafts: [] } });

      service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      service.draftInvoice({
        project_id: "PRJ-B",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });

      const allDrafts = service.listDrafts();
      expect(allDrafts.ok).toBe(true);
      if (!allDrafts.ok) return;
      expect(allDrafts.data.drafts.map((d) => d.id)).toEqual(["INV-1042", "INV-1043"]);
      expect(allDrafts.data.drafts[0]?.line_count).toBe(12);
      expect(allDrafts.data.drafts[0]?.amount_due).toBe(376.25);
      expect(allDrafts.data.drafts[1]?.line_count).toBe(1);
      expect(allDrafts.data.drafts[1]?.amount_due).toBe(-2500);

      // Filtered by project_id
      const prjAOnly = service.listDrafts({ project_id: "PRJ-A" });
      expect(prjAOnly.ok).toBe(true);
      if (!prjAOnly.ok) return;
      expect(prjAOnly.data.drafts.map((d) => d.id)).toEqual(["INV-1042"]);

      // Live recalculation: simulate another invoice consuming $300 of client retainer
      store.setClientRetainerBalance("CL-100", 200);
      const updatedSummary = service.listDrafts({ project_id: "PRJ-A" });
      expect(updatedSummary.ok).toBe(true);
      if (!updatedSummary.ok) return;
      expect(updatedSummary.data.drafts[0]?.retainer_applied).toBe(200);
      expect(updatedSummary.data.drafts[0]?.amount_due).toBe(676.25);

      const updatedDetail = service.getDraft({ invoice_id: "INV-1042" });
      expect(updatedDetail.ok).toBe(true);
      if (!updatedDetail.ok) return;
      expect(updatedDetail.data.invoice.retainer_applied).toBe(200);
      expect(updatedDetail.data.invoice.amount_due).toBe(676.25);
      expect(updatedDetail.data.invoice.lines).toHaveLength(12);

      // Live recalculation when all entries become billed elsewhere -> line_count: 0, $0.00
      store.markEntriesBilled(
        [
          "TE-0401",
          "TE-0402",
          "TE-0403",
          "TE-0404",
          "TE-0405",
          "TE-0406",
          "TE-0407",
          "TE-0408",
          "EX-0401",
          "EX-0402",
          "EX-0403"
        ],
        "INV-9999"
      );
      const zeroedSummary = service.listDrafts({ project_id: "PRJ-A" });
      expect(zeroedSummary.ok).toBe(true);
      if (!zeroedSummary.ok) return;
      expect(zeroedSummary.data.drafts[0]?.line_count).toBe(0);
      expect(zeroedSummary.data.drafts[0]?.total).toBe(0);
      expect(zeroedSummary.data.drafts[0]?.amount_due).toBe(0);
    });

    it("returns DRAFT_NOT_FOUND for unknown IDs and INVOICE_NOT_DRAFT for posted invoices", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const missing = service.getDraft({ invoice_id: "INV-9999" });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error.code).toBe("DRAFT_NOT_FOUND");

      const posted = service.getDraft({ invoice_id: "INV-1041" });
      expect(posted.ok).toBe(false);
      if (!posted.ok) expect(posted.error.code).toBe("INVOICE_NOT_DRAFT");
    });

    it("returns INVALID_INPUT instead of an incomplete draft when billing_period is missing", () => {
      const incomplete: Invoice = {
        id: "INV-9",
        status: "draft",
        project_id: "PRJ-A",
        client_id: "CL-100",
        invoice_date: "2026-04-14",
        lines: undefined as unknown as Invoice["lines"],
        subtotal: undefined as unknown as number,
        tax: undefined as unknown as number,
        total: undefined as unknown as number,
        retainer_applied: undefined as unknown as number,
        amount_due: undefined as unknown as number,
        payments: []
      };
      const store: InvoicingStore = {
        getMeta: () => ({ today: "2026-04-14", currency: "USD" }),
        getTaxConfig: () => ({ rate_pct: 0, applies_to: [] }),
        getClientById: () => undefined,
        getProjectById: () => undefined,
        getEmployeeById: () => undefined,
        getTimeEntriesByProject: () => [],
        getExpensesByProject: () => [],
        allocateNextInvoiceId: () => "INV-1001",
        saveOrReplaceProjectDraft: () => ({ replacedDraftId: null }),
        listDraftInvoices: () => [incomplete],
        getInvoiceById: () => incomplete
      };
      const service = new DraftInvoiceService(store);

      expect(() => service.listDrafts()).not.toThrow();
      const listed = service.listDrafts();
      expect(listed.ok).toBe(false);
      if (!listed.ok) expect(listed.error.code).toBe("INVALID_INPUT");

      expect(() => service.getDraft({ invoice_id: "INV-9" })).not.toThrow();
      const detail = service.getDraft({ invoice_id: "INV-9" });
      expect(detail.ok).toBe(false);
      if (!detail.ok) expect(detail.error.code).toBe("INVALID_INPUT");
    });
  });

  describe("Edge cases, custom-store numeric validation (FR-011), and exact line-item money breakdown reconciliation", () => {
    it("filters unbilled entries strictly on inclusive [start_date, end_date] boundaries (excludes start_date-1 and end_date+1)", () => {
      const data = createUncappedHourlyWorkspace();
      data.time_entries = [
        {
          id: "TE-BEFORE",
          date: "2026-03-31",
          project_id: "PRJ-A",
          employee_id: "EMP-1",
          hours: 1,
          description: "Day before period",
          status: "unbilled"
        },
        {
          id: "TE-START",
          date: "2026-04-01",
          project_id: "PRJ-A",
          employee_id: "EMP-1",
          hours: 1,
          description: "Exact start boundary",
          status: "unbilled"
        },
        {
          id: "TE-END",
          date: "2026-04-14",
          project_id: "PRJ-A",
          employee_id: "EMP-1",
          hours: 2,
          description: "Exact end boundary",
          status: "unbilled"
        },
        {
          id: "TE-AFTER",
          date: "2026-04-15",
          project_id: "PRJ-A",
          employee_id: "EMP-1",
          hours: 1,
          description: "Day after period",
          status: "unbilled"
        }
      ];
      data.expenses = [
        {
          id: "EX-BEFORE",
          date: "2026-03-31",
          project_id: "PRJ-A",
          category: "mileage",
          cost: 10,
          status: "unbilled"
        },
        {
          id: "EX-END",
          date: "2026-04-14",
          project_id: "PRJ-A",
          category: "mileage",
          cost: 20,
          status: "unbilled"
        },
        {
          id: "EX-AFTER",
          date: "2026-04-15",
          project_id: "PRJ-A",
          category: "mileage",
          cost: 30,
          status: "unbilled"
        }
      ];

      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(data);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;

      expect(res.data.invoice.lines.map((l) => l.source_id)).toEqual([
        "TE-START",
        "TE-END",
        "EX-END"
      ]);
      // 150 + 300 + 20 = 470 subtotal; tax = 20 * 8.25% = 1.65; total = 471.65
      expect(res.data.invoice.subtotal).toBe(470);
      expect(res.data.invoice.tax).toBe(1.65);
      expect(res.data.invoice.total).toBe(471.65);
      expect(verifyInvoiceReconciliation(res.data.invoice)).toBe(true);
    });

    it("returns structured INVALID_INPUT errors when a custom InvoicingStore supplies negative or NaN numeric fields", () => {
      function makeStubStore(overrides: {
        client?: Partial<Client>;
        tax?: Partial<TaxConfig>;
        project?: Partial<HourlyProject>;
        employee?: Partial<Employee>;
        timeEntries?: TimeEntry[];
        expenses?: Expense[];
      }): InvoicingStore {
        const client: Client = {
          id: "CL-1",
          name: "Stub Client",
          retainer_balance: 0,
          retainer_auto_apply: false,
          ...overrides.client
        };
        const tax: TaxConfig = {
          rate_pct: 8.25,
          applies_to: ["expense"],
          ...overrides.tax
        };
        const project: HourlyProject = {
          id: "PRJ-1",
          name: "Stub Project",
          client_id: "CL-1",
          contract_type: "hourly",
          labor_billed_to_date: 0,
          ...overrides.project
        };
        const employee: Employee = {
          id: "EMP-1",
          name: "Stub Emp",
          bill_rate: 100,
          ...overrides.employee
        };
        const timeEntries: TimeEntry[] = overrides.timeEntries ?? [
          {
            id: "TE-1",
            date: "2026-04-05",
            project_id: "PRJ-1",
            employee_id: "EMP-1",
            hours: 1,
            description: "Work",
            status: "unbilled"
          }
        ];
        const expenses: Expense[] = overrides.expenses ?? [];
        const invoices: Invoice[] = [];

        return {
          getMeta: () => ({ today: "2026-04-14", currency: "USD" }),
          getTaxConfig: () => tax,
          getClientById: (id) => (id === client.id ? client : undefined),
          getProjectById: (id) => (id === project.id ? project : undefined),
          getEmployeeById: (id) => (id === employee.id ? employee : undefined),
          getTimeEntriesByProject: () => timeEntries,
          getExpensesByProject: () => expenses,
          allocateNextInvoiceId: () => "INV-1001",
          saveOrReplaceProjectDraft: (draft) => {
            invoices.push(draft);
            return { replacedDraftId: null };
          },
          listDraftInvoices: () => invoices,
          getInvoiceById: (id) => invoices.find((i) => i.id === id)
        };
      }

      const invalidCases = [
        makeStubStore({ client: { retainer_balance: -50 } }),
        makeStubStore({ tax: { rate_pct: -1 } }),
        makeStubStore({ project: { labor_billed_to_date: Number.NaN } }),
        makeStubStore({
          project: { bill_max: { amount: -100, applies_to: "labor" } }
        }),
        makeStubStore({ employee: { bill_rate: -150 } }),
        makeStubStore({
          timeEntries: [
            {
              id: "TE-BAD",
              date: "2026-04-05",
              project_id: "PRJ-1",
              employee_id: "EMP-1",
              hours: Number.NaN,
              description: "Bad hours",
              status: "unbilled"
            }
          ]
        }),
        makeStubStore({
          timeEntries: [
            {
              id: "TE-WD",
              date: "2026-04-05",
              project_id: "PRJ-1",
              employee_id: "EMP-1",
              hours: 1,
              description: "Bad write-down",
              status: "unbilled",
              write_down_pct: 120
            }
          ]
        }),
        makeStubStore({
          timeEntries: [],
          expenses: [
            {
              id: "EX-BAD",
              date: "2026-04-05",
              project_id: "PRJ-1",
              category: "travel",
              cost: -20,
              status: "unbilled"
            }
          ]
        }),
        makeStubStore({
          timeEntries: [],
          expenses: [
            {
              id: "EX-MK",
              date: "2026-04-05",
              project_id: "PRJ-1",
              category: "travel",
              cost: 20,
              markup_pct: -5,
              status: "unbilled"
            }
          ]
        }),
        makeStubStore({
          timeEntries: [],
          expenses: [
            {
              id: "EX-WD",
              date: "2026-04-05",
              project_id: "PRJ-1",
              category: "travel",
              cost: 20,
              write_down_pct: -1,
              status: "unbilled"
            }
          ]
        }),
        makeStubStore({
          timeEntries: [],
          expenses: [
            {
              id: "EX-CAT",
              date: "2026-04-05",
              project_id: "PRJ-1",
              category: 12 as unknown as string,
              cost: 20,
              status: "unbilled"
            }
          ]
        })
      ];

      for (const stubStore of invalidCases) {
        const service = new DraftInvoiceService(stubStore);
        const res = service.draftInvoice({
          project_id: "PRJ-1",
          start_date: "2026-04-01",
          end_date: "2026-04-14"
        });
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.code).toBe("INVALID_INPUT");
        }
      }
    });

    it("reconciles every PRJ-A line item and money breakdown component in exact integer cents", () => {
      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(FIXTURE_DATA);
      if (!storeRes.ok) throw new Error("expected valid fixture");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;

      const inv = res.data.invoice;
      const laborLines = inv.lines.filter((l) => l.kind === "labor");
      const overageLines = inv.lines.filter((l) => l.kind === "overage_adjustment");
      const expenseLines = inv.lines.filter((l) => l.kind === "expense");

      // Exact component sums in integer cents
      const grossLaborCents = sumCents(laborLines.map((l) => amountToCents(l.amount)));
      const overageCents = sumCents(overageLines.map((l) => amountToCents(l.amount)));
      const netLaborCents = grossLaborCents + overageCents;
      const expenseCents = sumCents(expenseLines.map((l) => amountToCents(l.amount)));
      const taxableCents = sumCents(
        inv.lines.filter((l) => l.taxable).map((l) => amountToCents(l.amount))
      );
      const nonTaxableCents = sumCents(
        inv.lines.filter((l) => !l.taxable).map((l) => amountToCents(l.amount))
      );
      const allLinesSumCents = sumCents(inv.lines.map((l) => amountToCents(l.amount)));

      expect(grossLaborCents).toBe(121250n); // $1,212.50
      expect(overageCents).toBe(-61250n); // -$612.50
      expect(netLaborCents).toBe(60000n); // $600.00 remaining headroom
      expect(expenseCents).toBe(25520n); // $44.00 + $79.20 + $132.00 = $255.20
      expect(taxableCents).toBe(25520n);
      expect(nonTaxableCents).toBe(60000n);

      // Printed line sum === subtotal === nonTaxable + taxable
      expect(allLinesSumCents).toBe(nonTaxableCents + taxableCents);
      expect(allLinesSumCents).toBe(amountToCents(inv.subtotal));
      expect(amountToCents(inv.subtotal)).toBe(85520n); // $855.20

      // Tax computed strictly on printed taxable lines === $21.05
      const expectedTaxCents = computeInvoiceTax(inv.lines, FIXTURE_DATA.tax);
      expect(expectedTaxCents).toBe(2105n);
      expect(amountToCents(inv.tax)).toBe(expectedTaxCents);

      // Total === subtotal + tax === $876.25
      expect(amountToCents(inv.subtotal) + amountToCents(inv.tax)).toBe(
        amountToCents(inv.total)
      );
      expect(amountToCents(inv.total)).toBe(87625n);

      // Retainer applied === $500.00; amount_due === total - retainer === $376.25
      expect(amountToCents(inv.retainer_applied)).toBe(50000n);
      expect(
        amountToCents(inv.total) - amountToCents(inv.retainer_applied)
      ).toBe(amountToCents(inv.amount_due));
      expect(amountToCents(inv.amount_due)).toBe(37625n);

      expect(verifyInvoiceReconciliation(inv)).toBe(true);
    });

    it("reconciles mixed repeating-hour, write-down, multi-expense tax, and partial-retainer breakdown to the exact cent", () => {
      const workspace: WorkspaceData = {
        meta: { today: "2026-04-14", currency: "USD" },
        tax: { rate_pct: 8.25, applies_to: ["expense"] },
        client: {
          id: "CL-MIX",
          name: "Mixed Breakdown Client",
          retainer_balance: 100,
          retainer_auto_apply: true
        },
        employees: [{ id: "EMP-1", name: "A. Rivera", bill_rate: 150 }],
        projects: [
          {
            id: "PRJ-MIX",
            name: "Mixed Money Breakdown",
            client_id: "CL-MIX",
            contract_type: "hourly",
            labor_billed_to_date: 0
          }
        ],
        time_entries: [
          // 0.333333 * 150 = 49.99995 -> $50.00
          {
            id: "TE-M1",
            date: "2026-04-02",
            project_id: "PRJ-MIX",
            employee_id: "EMP-1",
            hours: 0.333333,
            description: "Call",
            status: "unbilled"
          },
          // 1.5 * 150 * (1 - 0.15) = 191.25; net rate = 127.50
          {
            id: "TE-M2",
            date: "2026-04-03",
            project_id: "PRJ-MIX",
            employee_id: "EMP-1",
            hours: 1.5,
            description: "Review",
            status: "unbilled",
            write_down_pct: 15
          }
        ],
        expenses: [
          // 3 * $10.00 = $30.00 taxable -> subtotal tax = round2(30 * 8.25%) = $2.48 (not 3 * $0.83 = $2.49)
          { id: "EX-M1", date: "2026-04-04", project_id: "PRJ-MIX", category: "supplies", cost: 10, markup_pct: 0, status: "unbilled" },
          { id: "EX-M2", date: "2026-04-05", project_id: "PRJ-MIX", category: "supplies", cost: 10, markup_pct: 0, status: "unbilled" },
          { id: "EX-M3", date: "2026-04-06", project_id: "PRJ-MIX", category: "supplies", cost: 10, markup_pct: 0, status: "unbilled" },
          // 100% written-down expense -> $0.00 amount, $0.00 tax
          { id: "EX-M4", date: "2026-04-07", project_id: "PRJ-MIX", category: "printing", cost: 50, markup_pct: 10, write_down_pct: 100, status: "unbilled" }
        ],
        invoices: []
      };

      const storeRes = InMemoryInvoicingStore.fromWorkspaceData(workspace);
      if (!storeRes.ok) throw new Error("expected valid workspace");
      const service = new DraftInvoiceService(storeRes.data);

      const res = service.draftInvoice({
        project_id: "PRJ-MIX",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      expect(res.ok).toBe(true);
      if (!res.ok || res.data.outcome !== "drafted") return;

      const inv = res.data.invoice;
      expect(inv.lines.map((l) => [l.source_id, l.rate, l.amount, l.taxable])).toEqual([
        ["TE-M1", 150, 50, false],
        ["TE-M2", 127.5, 191.25, false],
        ["EX-M1", 10, 10, true],
        ["EX-M2", 10, 10, true],
        ["EX-M3", 10, 10, true],
        ["EX-M4", 0, 0, true]
      ]);

      const printedSumCents = sumCents(inv.lines.map((l) => amountToCents(l.amount)));
      // Labor: $50.00 + $191.25 = $241.25; Expenses: $30.00; Subtotal: $271.25
      expect(printedSumCents).toBe(27125n);
      expect(amountToCents(inv.subtotal)).toBe(27125n);
      // Tax: $30.00 * 8.25% = $2.475 -> $2.48
      expect(amountToCents(inv.tax)).toBe(248n);
      // Total: $271.25 + $2.48 = $273.73
      expect(amountToCents(inv.total)).toBe(27373n);
      // Retainer: $100.00 -> Amount Due: $173.73
      expect(amountToCents(inv.retainer_applied)).toBe(10000n);
      expect(amountToCents(inv.amount_due)).toBe(17373n);
      expect(verifyInvoiceReconciliation(inv)).toBe(true);
    });
  });
});
