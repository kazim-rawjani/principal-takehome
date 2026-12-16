import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { Expense, TimeEntry, WorkspaceData } from "../../src/domain/types.js";
import { InvoicingEngine } from "../../src/services/invoicing-engine.js";

const FIXTURE_DATA = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixture.json"), "utf-8")
) as WorkspaceData;

const ITERATIONS = 200;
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
      id: `TE-S-${String(i).padStart(4, "0")}`,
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
      id: `EX-S-${String(i).padStart(4, "0")}`,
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
    invoices: []
  };
}

describe("Performance gate (Constitution Principle IV: p99 < 200 ms)", () => {
  it("keeps draftInvoice, listDrafts, and getDraft p99 well below 200 ms over 200 iterations on fixture.json", () => {
    const engineRes = InvoicingEngine.fromJson(FIXTURE_DATA);
    if (!engineRes.ok) throw new Error("expected valid fixture");
    const engine = engineRes.data;

    const draftTimes: number[] = [];
    const listTimes: number[] = [];
    const getTimes: number[] = [];
    let latestDraftId = "";

    for (let i = 0; i < ITERATIONS; i += 1) {
      const t0 = performance.now();
      const draftRes = engine.draftInvoice({
        project_id: "PRJ-A",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      draftTimes.push(performance.now() - t0);
      expect(draftRes.ok).toBe(true);
      if (draftRes.ok && draftRes.data.outcome === "drafted") {
        latestDraftId = draftRes.data.invoice.id;
      }

      const t1 = performance.now();
      const listRes = engine.listDrafts();
      listTimes.push(performance.now() - t1);
      expect(listRes.ok).toBe(true);

      const t2 = performance.now();
      const getRes = engine.getDraft({ invoice_id: latestDraftId });
      getTimes.push(performance.now() - t2);
      expect(getRes.ok).toBe(true);
    }

    expect(computeP99Ms(draftTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(listTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(getTimes)).toBeLessThan(P99_BUDGET_MS);
  });

  it("keeps draftInvoice, listDrafts, and getDraft p99 < 200 ms over 200 iterations on a 1,000-entry stress project", () => {
    const engineRes = InvoicingEngine.fromJson(buildStressWorkspace());
    if (!engineRes.ok) throw new Error("expected valid stress workspace");
    const engine = engineRes.data;

    const draftTimes: number[] = [];
    const listTimes: number[] = [];
    const getTimes: number[] = [];
    let latestDraftId = "";

    for (let i = 0; i < ITERATIONS; i += 1) {
      const t0 = performance.now();
      const draftRes = engine.draftInvoice({
        project_id: "PRJ-STRESS",
        start_date: "2026-04-01",
        end_date: "2026-04-14"
      });
      draftTimes.push(performance.now() - t0);
      expect(draftRes.ok).toBe(true);
      if (draftRes.ok && draftRes.data.outcome === "drafted") {
        latestDraftId = draftRes.data.invoice.id;
      }

      const t1 = performance.now();
      const listRes = engine.listDrafts();
      listTimes.push(performance.now() - t1);
      expect(listRes.ok).toBe(true);

      const t2 = performance.now();
      const getRes = engine.getDraft({ invoice_id: latestDraftId });
      getTimes.push(performance.now() - t2);
      expect(getRes.ok).toBe(true);
    }

    expect(computeP99Ms(draftTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(listTimes)).toBeLessThan(P99_BUDGET_MS);
    expect(computeP99Ms(getTimes)).toBeLessThan(P99_BUDGET_MS);
  });
});
