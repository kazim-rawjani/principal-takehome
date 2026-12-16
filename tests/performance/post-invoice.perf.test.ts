import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { Expense, TimeEntry, WorkspaceData } from "../../src/domain/types.js";
import { InvoicingEngine } from "../../src/services/invoicing-engine.js";

const FIXTURE_DATA = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixture.json"), "utf-8")
) as WorkspaceData;

const ITERATIONS = 100;
const P99_BUDGET_MS = 200;

function computeP99Ms(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.99) - 1);
  return sorted[index]!;
}

function buildStressWorkspace(): WorkspaceData {
  const timeEntries: TimeEntry[] = [];
  for (let i = 1; i <= 700; i += 1) {
    const day = String(((i - 1) % 14) + 1).padStart(2, "0");
    timeEntries.push({
      id: `TE-PS-${String(i).padStart(4, "0")}`,
      date: `2026-04-${day}`,
      project_id: "PRJ-STRESS",
      employee_id: i % 2 === 0 ? "EMP-1" : "EMP-2",
      hours: i % 3 === 0 ? 0.333333 : 1.25,
      description: `Engineering task #${i}`,
      status: "unbilled",
      write_down_pct: i % 5 === 0 ? 15 : undefined
    });
  }

  const expenses: Expense[] = [];
  for (let i = 1; i <= 300; i += 1) {
    const day = String(((i - 1) % 14) + 1).padStart(2, "0");
    expenses.push({
      id: `EX-PS-${String(i).padStart(4, "0")}`,
      date: `2026-04-${day}`,
      project_id: "PRJ-STRESS",
      category: i % 2 === 0 ? "printing" : "travel",
      cost: 42.5,
      markup_pct: 10,
      write_down_pct: i % 4 === 0 ? 10 : undefined,
      status: "unbilled"
    });
  }

  return {
    meta: { today: "2026-04-14", currency: "USD" },
    accounting_periods: [
      { period: "2026-03", start: "2026-03-01", end: "2026-03-31", status: "closed" },
      { period: "2026-04", start: "2026-04-01", end: "2026-04-30", status: "open" }
    ],
    chart_of_accounts: FIXTURE_DATA.chart_of_accounts,
    tax: { rate_pct: 8.25, applies_to: ["expense"] },
    client: {
      id: "CL-STRESS",
      name: "Stress Test Enterprise",
      retainer_balance: 5000,
      retainer_auto_apply: true
    },
    employees: [
      { id: "EMP-1", name: "A. Rivera", bill_rate: 150 },
      { id: "EMP-2", name: "J. Okafor", bill_rate: 125 }
    ],
    projects: [
      {
        id: "PRJ-STRESS",
        name: "1000-Entry Stress Project",
        client_id: "CL-STRESS",
        contract_type: "hourly",
        bill_max: { amount: 100000, applies_to: "labor" },
        labor_billed_to_date: 50000
      }
    ],
    time_entries: timeEntries,
    expenses,
    invoices: [],
    journal_entries: []
  };
}

describe("Post Invoice Performance Gate (Constitution Principle IV: p99 < 200 ms)", () => {
  it("keeps postInvoice, getInvoice, and listJournalEntries p99 < 200 ms on fixture.json", () => {
    const postTimes: number[] = [];
    const getInvoiceTimes: number[] = [];
    const listJournalTimes: number[] = [];

    for (let i = 0; i < ITERATIONS; i += 1) {
      const engineRes = InvoicingEngine.fromJson(FIXTURE_DATA);
      if (!engineRes.ok) throw new Error("expected valid fixture");
      const engine = engineRes.data;

      const draft = engine.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!draft.ok || draft.data.outcome !== "drafted") throw new Error("expected draft");

      const t0 = performance.now();
      const postRes = engine.postInvoice({ invoice_id: draft.data.invoice.id });
      postTimes.push(performance.now() - t0);
      expect(postRes.ok).toBe(true);

      const t1 = performance.now();
      const getRes = engine.getInvoice({ invoice_id: draft.data.invoice.id });
      getInvoiceTimes.push(performance.now() - t1);
      expect(getRes.ok).toBe(true);

      const t2 = performance.now();
      const listRes = engine.listJournalEntries({ source: draft.data.invoice.id });
      listJournalTimes.push(performance.now() - t2);
      expect(listRes.ok).toBe(true);
    }

    expect(computeP99Ms(postTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(getInvoiceTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(listJournalTimes)).toBeLessThan(P99_BUDGET_MS);
  });

  it("keeps postInvoice, getInvoice, and listJournalEntries p99 < 200 ms on a 1,000-line stress draft", () => {
    const stressData = buildStressWorkspace();
    const postTimes: number[] = [];
    const getInvoiceTimes: number[] = [];
    const listJournalTimes: number[] = [];

    for (let i = 0; i < 30; i += 1) {
      const engineRes = InvoicingEngine.fromJson(stressData);
      if (!engineRes.ok) throw new Error("expected valid stress workspace");
      const engine = engineRes.data;

      const draft = engine.draftInvoice({
        project_id: "PRJ-STRESS",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      if (!draft.ok || draft.data.outcome !== "drafted") throw new Error("expected draft");

      const t0 = performance.now();
      const postRes = engine.postInvoice({ invoice_id: draft.data.invoice.id });
      postTimes.push(performance.now() - t0);
      expect(postRes.ok).toBe(true);

      const t1 = performance.now();
      const getRes = engine.getInvoice({ invoice_id: draft.data.invoice.id });
      getInvoiceTimes.push(performance.now() - t1);
      expect(getRes.ok).toBe(true);

      const t2 = performance.now();
      const listRes = engine.listJournalEntries();
      listJournalTimes.push(performance.now() - t2);
      expect(listRes.ok).toBe(true);
    }

    expect(computeP99Ms(postTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(getInvoiceTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(listJournalTimes)).toBeLessThan(P99_BUDGET_MS);
  });
});
