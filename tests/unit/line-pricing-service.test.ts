import { describe, expect, it } from "vitest";
import type {
  Client,
  Employee,
  Expense,
  FixedFeeProject,
  HourlyProject,
  InvoiceLine,
  TaxConfig,
  TimeEntry
} from "../../src/domain/types.js";
import { centsToAmount } from "../../src/lib/money.js";
import {
  computeBillMaxOverage,
  computeInvoiceTax,
  computeRetainerApplied,
  priceExpenseLine,
  priceFixedFeeProgress,
  priceLaborLine,
  verifyInvoiceReconciliation
} from "../../src/services/line-pricing-service.js";

const EXPENSE_TAX: TaxConfig = { rate_pct: 8.25, applies_to: ["expense"] };
const EMP_1: Employee = { id: "EMP-1", name: "A. Rivera", bill_rate: 150 };
const EMP_2: Employee = { id: "EMP-2", name: "J. Okafor", bill_rate: 125 };

describe("line-pricing-service (US1–US4)", () => {
  describe("priceLaborLine", () => {
    it("prices repeating decimal hours accurately with half-away-from-zero rounding (TE-0401..0408)", () => {
      const te0401: TimeEntry = {
        id: "TE-0401",
        date: "2026-04-01",
        project_id: "PRJ-A",
        employee_id: "EMP-1",
        hours: 0.333333,
        description: "Client call - door hardware",
        status: "unbilled"
      };
      expect(priceLaborLine(te0401, EMP_1, EXPENSE_TAX)).toEqual({
        source_id: "TE-0401",
        kind: "labor",
        description: "Client call - door hardware",
        quantity: 0.333333,
        rate: 150,
        amount: 50,
        taxable: false
      });

      const te0407: TimeEntry = {
        id: "TE-0407",
        date: "2026-04-09",
        project_id: "PRJ-A",
        employee_id: "EMP-2",
        hours: 0.45,
        description: "Consultant coordination",
        status: "unbilled"
      };
      expect(priceLaborLine(te0407, EMP_2, EXPENSE_TAX).amount).toBe(56.25);
    });

    it("applies write-down directly to printed net effective rate and amount (TE-0406)", () => {
      const te0406: TimeEntry = {
        id: "TE-0406",
        date: "2026-04-08",
        project_id: "PRJ-A",
        employee_id: "EMP-2",
        hours: 3,
        description: "Rework of stair detail",
        status: "unbilled",
        write_down_pct: 20
      };
      expect(priceLaborLine(te0406, EMP_2, EXPENSE_TAX)).toEqual({
        source_id: "TE-0406",
        kind: "labor",
        description: "Rework of stair detail",
        quantity: 3,
        rate: 100,
        amount: 300,
        taxable: false
      });
    });

    it("supports 100% write-down producing $0.00 net rate and amount", () => {
      const freebie: TimeEntry = {
        id: "TE-FREE",
        date: "2026-04-10",
        project_id: "PRJ-A",
        employee_id: "EMP-1",
        hours: 2,
        description: "Complimentary review",
        status: "unbilled",
        write_down_pct: 100
      };
      const line = priceLaborLine(freebie, EMP_1, EXPENSE_TAX);
      expect(line.rate).toBe(0);
      expect(line.amount).toBe(0);
    });

    it("marks labor lines non-taxable even when tax.applies_to includes labor", () => {
      const entry: TimeEntry = {
        id: "TE-1",
        date: "2026-04-01",
        project_id: "PRJ-A",
        employee_id: "EMP-1",
        hours: 1,
        description: "Design",
        status: "unbilled"
      };
      expect(
        priceLaborLine(entry, EMP_1, { rate_pct: 5, applies_to: ["labor"] }).taxable
      ).toBe(false);
      expect(priceLaborLine(entry, EMP_1, EXPENSE_TAX).taxable).toBe(false);
    });
  });

  describe("priceExpenseLine", () => {
    it("applies markup first, then write-down (pecking order) for EX-0401..0403", () => {
      const ex0401: Expense = {
        id: "EX-0401",
        date: "2026-04-02",
        project_id: "PRJ-A",
        category: "mileage",
        cost: 40,
        markup_pct: 10,
        status: "unbilled"
      };
      const ex0402: Expense = {
        id: "EX-0402",
        date: "2026-04-06",
        project_id: "PRJ-A",
        category: "printing",
        cost: 80,
        markup_pct: 10,
        write_down_pct: 10,
        status: "unbilled"
      };
      const ex0403: Expense = {
        id: "EX-0403",
        date: "2026-04-08",
        project_id: "PRJ-A",
        category: "travel",
        cost: 120,
        markup_pct: 10,
        status: "unbilled"
      };

      expect(priceExpenseLine(ex0401, EXPENSE_TAX)).toEqual({
        source_id: "EX-0401",
        kind: "expense",
        description: "Mileage",
        quantity: 1,
        rate: 44,
        amount: 44,
        taxable: true
      });
      expect(priceExpenseLine(ex0402, EXPENSE_TAX)).toEqual({
        source_id: "EX-0402",
        kind: "expense",
        description: "Printing",
        quantity: 1,
        rate: 79.2,
        amount: 79.2,
        taxable: true
      });
      expect(priceExpenseLine(ex0403, EXPENSE_TAX)).toEqual({
        source_id: "EX-0403",
        kind: "expense",
        description: "Travel",
        quantity: 1,
        rate: 132,
        amount: 132,
        taxable: true
      });
    });

    it("defaults omitted markup_pct and write_down_pct to 0", () => {
      const bare: Expense = {
        id: "EX-BARE",
        date: "2026-04-05",
        project_id: "PRJ-A",
        category: "courier",
        cost: 25,
        status: "unbilled"
      };
      const line = priceExpenseLine(bare, EXPENSE_TAX);
      expect(line.amount).toBe(25);
      expect(line.rate).toBe(25);
      expect(line.description).toBe("Courier");
    });

    it("supports 100% expense write-down producing $0.00 line amount and $0.00 tax", () => {
      const waived: Expense = {
        id: "EX-WAIVED",
        date: "2026-04-09",
        project_id: "PRJ-A",
        category: "printing",
        cost: 80,
        markup_pct: 10,
        write_down_pct: 100,
        status: "unbilled"
      };
      const line = priceExpenseLine(waived, EXPENSE_TAX);
      expect(line.rate).toBe(0);
      expect(line.amount).toBe(0);
      expect(line.taxable).toBe(true);
      expect(computeInvoiceTax([line], EXPENSE_TAX)).toBe(0n);
    });
  });

  describe("computeBillMaxOverage (US2)", () => {
    const sampleLabor: InvoiceLine[] = [
      {
        source_id: "TE-1",
        kind: "labor",
        description: "Work",
        quantity: 8,
        rate: 151.56,
        amount: 1212.5,
        taxable: false
      }
    ];

    it("returns negative non-taxable overage line when labor exceeds remaining headroom (PRJ-A: -$612.50)", () => {
      const prjA: HourlyProject = {
        id: "PRJ-A",
        name: "Harbor Library Renovation",
        client_id: "CL-100",
        contract_type: "hourly",
        bill_max: { amount: 10000, applies_to: "labor" },
        labor_billed_to_date: 9400
      };
      expect(computeBillMaxOverage(prjA, sampleLabor)).toEqual({
        source_id: null,
        kind: "overage_adjustment",
        description: "Bill Max overage adjustment",
        quantity: 1,
        rate: -612.5,
        amount: -612.5,
        taxable: false
      });
    });

    it("offsets 100% of period labor when cap is already exhausted or exceeded", () => {
      const exhausted: HourlyProject = {
        id: "PRJ-EX",
        name: "Exhausted",
        client_id: "CL-100",
        contract_type: "hourly",
        bill_max: { amount: 5000, applies_to: "labor" },
        labor_billed_to_date: 5100
      };
      const line = computeBillMaxOverage(exhausted, [
        {
          source_id: "TE-1",
          kind: "labor",
          description: "Work",
          quantity: 2,
          rate: 150,
          amount: 300,
          taxable: false
        }
      ]);
      expect(line?.amount).toBe(-300);
      expect(line?.taxable).toBe(false);
    });

    it("returns null when within cap, no bill_max is set, or no labor lines exist", () => {
      const uncapped: HourlyProject = {
        id: "PRJ-U",
        name: "Uncapped",
        client_id: "CL-100",
        contract_type: "hourly",
        labor_billed_to_date: 9400
      };
      expect(computeBillMaxOverage(uncapped, sampleLabor)).toBeNull();

      const withinCap: HourlyProject = {
        ...uncapped,
        bill_max: { amount: 12000, applies_to: "labor" }
      };
      expect(computeBillMaxOverage(withinCap, sampleLabor)).toBeNull();
      expect(computeBillMaxOverage(withinCap, [])).toBeNull();
    });
  });

  describe("priceFixedFeeProgress (US3)", () => {
    it("issues a negative non-taxable credit line on downward percent-complete revision (PRJ-B: -$2,500.00)", () => {
      const prjB: FixedFeeProject = {
        id: "PRJ-B",
        name: "Pine Street Masterplan",
        client_id: "CL-100",
        contract_type: "fixed_fee",
        fee: 50000,
        percent_complete_billed: 60,
        billed_to_date: 30000,
        percent_complete_current: 55
      };
      const res = priceFixedFeeProgress(prjB);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data).toEqual({
        source_id: "PRJ-B",
        kind: "fixed_fee",
        description: "Fixed fee progress credit (60% -> 55%)",
        quantity: 1,
        rate: -2500,
        amount: -2500,
        taxable: false
      });
    });

    it("issues a positive non-taxable progress line when percent complete increases (+$7,500.00)", () => {
      const prjUp: FixedFeeProject = {
        id: "PRJ-UP",
        name: "Expansion",
        client_id: "CL-100",
        contract_type: "fixed_fee",
        fee: 50000,
        percent_complete_billed: 60,
        billed_to_date: 30000,
        percent_complete_current: 75
      };
      const res = priceFixedFeeProgress(prjUp);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.data?.amount).toBe(7500);
      expect(res.data?.taxable).toBe(false);
    });

    it("returns ok(null) when percent-complete delta is $0.00 and rejects out-of-range percentages", () => {
      const flat: FixedFeeProject = {
        id: "PRJ-FLAT",
        name: "Flat",
        client_id: "CL-100",
        contract_type: "fixed_fee",
        fee: 50000,
        percent_complete_billed: 60,
        billed_to_date: 30000,
        percent_complete_current: 60
      };
      expect(priceFixedFeeProgress(flat)).toEqual({ ok: true, data: null });

      const badPct: FixedFeeProject = { ...flat, percent_complete_current: 105 };
      const errRes = priceFixedFeeProgress(badPct);
      expect(errRes.ok).toBe(false);
      if (!errRes.ok) expect(errRes.error.code).toBe("INVALID_INPUT");
    });

    it("rejects a negative or out-of-sync billed_to_date before printing a line", () => {
      const base: FixedFeeProject = {
        id: "PRJ-B",
        name: "Pine Street Masterplan",
        client_id: "CL-100",
        contract_type: "fixed_fee",
        fee: 50000,
        percent_complete_billed: 60,
        billed_to_date: 30000,
        percent_complete_current: 55
      };

      const negative = priceFixedFeeProgress({ ...base, billed_to_date: -2500 });
      expect(negative.ok).toBe(false);
      if (!negative.ok) expect(negative.error.code).toBe("INVALID_INPUT");

      const mismatched = priceFixedFeeProgress({
        ...base,
        percent_complete_current: 60,
        billed_to_date: 29000
      });
      expect(mismatched.ok).toBe(false);
      if (!mismatched.ok) {
        expect(mismatched.error.message).toContain("billed_to_date");
        expect(mismatched.error.message).not.toContain("{");
      }
    });
  });

  describe("computeInvoiceTax", () => {
    it("computes tax on printed taxable subtotal (255.20 * 8.25% = 21.05)", () => {
      const lines: InvoiceLine[] = [
        {
          source_id: "TE-1",
          kind: "labor",
          description: "Labor",
          quantity: 1,
          rate: 150,
          amount: 150,
          taxable: false
        },
        {
          source_id: "EX-0401",
          kind: "expense",
          description: "Mileage",
          quantity: 1,
          rate: 44,
          amount: 44,
          taxable: true
        },
        {
          source_id: "EX-0402",
          kind: "expense",
          description: "Printing",
          quantity: 1,
          rate: 79.2,
          amount: 79.2,
          taxable: true
        },
        {
          source_id: "EX-0403",
          kind: "expense",
          description: "Travel",
          quantity: 1,
          rate: 132,
          amount: 132,
          taxable: true
        }
      ];
      expect(centsToAmount(computeInvoiceTax(lines, EXPENSE_TAX))).toBe(21.05);
    });

    it("avoids penny drift across multiple taxable expenses (3 * $10.00 * 8.25% = $2.48, not $2.49)", () => {
      const lines: InvoiceLine[] = [1, 2, 3].map((n) => ({
        source_id: `EX-${n}`,
        kind: "expense",
        description: "Supplies",
        quantity: 1,
        rate: 10,
        amount: 10,
        taxable: true
      }));
      expect(centsToAmount(computeInvoiceTax(lines, EXPENSE_TAX))).toBe(2.48);
    });
  });

  describe("computeRetainerApplied (US4)", () => {
    const autoOnClient: Client = {
      id: "CL-1",
      name: "Auto On",
      retainer_balance: 500,
      retainer_auto_apply: true
    };
    const autoOffClient: Client = {
      id: "CL-2",
      name: "Auto Off",
      retainer_balance: 500,
      retainer_auto_apply: false
    };
    const omittedFlagClient: Client = {
      id: "CL-3",
      name: "Omitted Flag",
      retainer_balance: 500
    };

    it("applies min(retainer_balance, total) when retainer_auto_apply is true and total > 0", () => {
      expect(computeRetainerApplied(autoOnClient, 87625n)).toBe(50000n);
      expect(computeRetainerApplied(autoOnClient, 45000n)).toBe(45000n);
    });

    it("returns 0n when retainer_auto_apply is false/omitted, balance is 0, or total <= 0", () => {
      expect(computeRetainerApplied(autoOffClient, 87625n)).toBe(0n);
      expect(computeRetainerApplied(omittedFlagClient, 87625n)).toBe(0n);
      expect(
        computeRetainerApplied({ ...autoOnClient, retainer_balance: 0 }, 87625n)
      ).toBe(0n);
      expect(
        computeRetainerApplied(
          { id: "CL-4", name: "Omitted Balance", retainer_auto_apply: true },
          87625n
        )
      ).toBe(0n);
      expect(computeRetainerApplied(autoOnClient, -250000n)).toBe(0n);
      expect(computeRetainerApplied(autoOnClient, 0n)).toBe(0n);
    });
  });

  describe("verifyInvoiceReconciliation", () => {
    it("returns true when printed lines, subtotal, tax, total, retainer, and amount_due reconcile", () => {
      expect(
        verifyInvoiceReconciliation({
          lines: [
            {
              source_id: "EX-1",
              kind: "expense",
              description: "Printing",
              quantity: 1,
              rate: 55,
              amount: 55,
              taxable: true
            }
          ],
          subtotal: 55,
          tax: 4.54,
          total: 59.54,
          retainer_applied: 50,
          amount_due: 9.54
        })
      ).toBe(true);
    });

    it("returns false when subtotal, total, retainer bounds, or amount_due drift by even $0.01", () => {
      expect(
        verifyInvoiceReconciliation({
          lines: [
            {
              source_id: "EX-1",
              kind: "expense",
              description: "Printing",
              quantity: 1,
              rate: 55,
              amount: 55,
              taxable: true
            }
          ],
          subtotal: 55.01,
          tax: 4.54,
          total: 59.55,
          retainer_applied: 0,
          amount_due: 59.55
        })
      ).toBe(false);

      expect(
        verifyInvoiceReconciliation({
          lines: [
            {
              source_id: "FF-1",
              kind: "fixed_fee",
              description: "Credit",
              quantity: 1,
              rate: -2500,
              amount: -2500,
              taxable: false
            }
          ],
          subtotal: -2500,
          tax: 0,
          total: -2500,
          retainer_applied: 100,
          amount_due: -2600
        })
      ).toBe(false);
    });
  });
});
