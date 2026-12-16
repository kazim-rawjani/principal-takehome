/**
 * Pure monetary line-pricing, Bill Max overage, fixed-fee progress, tax
 * calculation, retainer application, and reconciliation service.
 *
 * All calculations execute in exact base-10 BigInt decimal arithmetic and round
 * to integer cents (`$0.01`) via symmetric half-away-from-zero (Constitution
 * Principle II). No floating-point math is used for money.
 */

import { err, ok, type ServiceResult } from "../domain/errors.js";
import type {
  Client,
  Employee,
  Expense,
  FixedFeeProject,
  HourlyProject,
  Invoice,
  InvoiceLine,
  TaxConfig,
  TimeEntry
} from "../domain/types.js";
import {
  addDecimal,
  amountToCents,
  centsToAmount,
  centsToDecimal,
  divDecimalByPowerOf10,
  maxCents,
  minCents,
  mulDecimal,
  parseDecimal,
  roundHalfUpToCents,
  roundPercentOfAmount,
  subDecimal,
  sumCents,
  type Cents
} from "../lib/money.js";

const HUNDRED = parseDecimal(100);

function formatExpenseCategory(category: string): string {
  const normalized = category.trim().replace(/[_-]+/g, " ");
  if (normalized.length === 0) {
    return "Expense";
  }
  return normalized
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Prices a single unbilled hourly time entry following the canonical pecking
 * order: `hours * bill_rate * (1 - write_down_pct / 100)`.
 *
 * Written-down lines print the net effective rate and net 2 dp amount directly
 * with no separate write-down line (Assumption A14).
 *
 * @param entry - Unbilled `TimeEntry` record.
 * @param employee - Owning `Employee` supplying `bill_rate`.
 * @param _taxConfig - Accepted for call-site symmetry. Labor lines are always non-taxable (FR-003), even when `applies_to` includes `"labor"`.
 * @returns Client-visible `InvoiceLine` rounded to 2 decimal places.
 */
export function priceLaborLine(
  entry: TimeEntry,
  employee: Employee,
  _taxConfig: TaxConfig
): InvoiceLine {
  const writeDownPct = entry.write_down_pct ?? 0;
  const retentionFactor = divDecimalByPowerOf10(
    subDecimal(HUNDRED, parseDecimal(writeDownPct)),
    2
  );
  const billRate = parseDecimal(employee.bill_rate);
  const netRateExact = mulDecimal(billRate, retentionFactor);
  const netRateCents = roundHalfUpToCents(netRateExact);

  const amountExact = mulDecimal(parseDecimal(entry.hours), netRateExact);
  const amountCents = roundHalfUpToCents(amountExact);

  return {
    source_id: entry.id,
    kind: "labor",
    description: entry.description,
    quantity: entry.hours,
    rate: centsToAmount(netRateCents),
    amount: centsToAmount(amountCents),
    taxable: false
  };
}

/**
 * Prices a single unbilled reimbursable expense following the canonical pecking
 * order: `cost * (1 + markup_pct / 100) * (1 - write_down_pct / 100)`.
 *
 * Markup applies before write-down, and tax is later calculated at the invoice
 * taxable-subtotal level (Assumption A14).
 *
 * @param expense - Unbilled `Expense` record.
 * @param taxConfig - Workspace sales tax configuration.
 * @returns Client-visible `InvoiceLine` rounded to 2 decimal places.
 */
export function priceExpenseLine(
  expense: Expense,
  taxConfig: TaxConfig
): InvoiceLine {
  const markupPct = expense.markup_pct ?? 0;
  const writeDownPct = expense.write_down_pct ?? 0;

  const markupFactor = divDecimalByPowerOf10(
    addDecimal(HUNDRED, parseDecimal(markupPct)),
    2
  );
  const retentionFactor = divDecimalByPowerOf10(
    subDecimal(HUNDRED, parseDecimal(writeDownPct)),
    2
  );

  const markedUp = mulDecimal(parseDecimal(expense.cost), markupFactor);
  const netExact = mulDecimal(markedUp, retentionFactor);
  const amountCents = roundHalfUpToCents(netExact);
  const amount = centsToAmount(amountCents);

  return {
    source_id: expense.id,
    kind: "expense",
    description: formatExpenseCategory(expense.category),
    quantity: 1,
    rate: amount,
    amount,
    taxable: taxConfig.applies_to.includes("expense")
  };
}

/**
 * Computes the single negative, non-taxable `overage_adjustment` line when
 * period labor exceeds an hourly project's remaining labor-only Bill Max
 * headroom (`max(0, bill_max.amount - labor_billed_to_date)`).
 *
 * All full labor lines remain visible and reimbursable expenses bill outside
 * the cap (Assumption A15).
 *
 * @param project - Hourly project (optionally carrying `bill_max`).
 * @param laborLines - Priced labor `InvoiceLine` items for the current period.
 * @returns Negative `overage_adjustment` line when cap is exceeded, or `null`.
 */
export function computeBillMaxOverage(
  project: HourlyProject,
  laborLines: readonly InvoiceLine[]
): InvoiceLine | null {
  if (
    !project.bill_max ||
    project.bill_max.applies_to !== "labor" ||
    laborLines.length === 0
  ) {
    return null;
  }

  const capCents = amountToCents(project.bill_max.amount);
  const billedCents = amountToCents(project.labor_billed_to_date);
  const headroomCents = maxCents(0n, capCents - billedCents);
  const periodLaborCents = sumCents(
    laborLines.map((line) => amountToCents(line.amount))
  );

  if (periodLaborCents <= headroomCents) {
    return null;
  }

  const overageCents = periodLaborCents - headroomCents;
  const negativeAmount = centsToAmount(-overageCents);

  return {
    source_id: null,
    kind: "overage_adjustment",
    description: "Bill Max overage adjustment",
    quantity: 1,
    rate: negativeAmount,
    amount: negativeAmount,
    taxable: false
  };
}

/**
 * Computes the percent-complete progress billing or downward-revision credit
 * line for a fixed-fee project:
 * `delta = round2(fee * percent_complete_current / 100) - billed_to_date`.
 *
 * Returns `ok(null)` when `delta === 0` and `err("INVALID_INPUT", ...)` when
 * fee or completion percentages fall outside valid bounds (Assumption A9).
 *
 * @param project - Fixed-fee project record.
 * @returns `ServiceResult<InvoiceLine | null>` containing the non-taxable `fixed_fee` line or `null`.
 */
export function priceFixedFeeProgress(
  project: FixedFeeProject
): ServiceResult<InvoiceLine | null> {
  if (!Number.isFinite(project.fee) || project.fee < 0) {
    return err(
      "INVALID_INPUT",
      `Fixed-fee project "${project.id}" has invalid fee: ${String(project.fee)}.`
    );
  }
  if (
    !Number.isFinite(project.percent_complete_current) ||
    project.percent_complete_current < 0 ||
    project.percent_complete_current > 100
  ) {
    return err(
      "INVALID_INPUT",
      `Fixed-fee project "${project.id}" has out-of-range percent_complete_current: ${String(project.percent_complete_current)}.`
    );
  }
  if (
    !Number.isFinite(project.percent_complete_billed) ||
    project.percent_complete_billed < 0 ||
    project.percent_complete_billed > 100
  ) {
    return err(
      "INVALID_INPUT",
      `Fixed-fee project "${project.id}" has out-of-range percent_complete_billed: ${String(project.percent_complete_billed)}.`
    );
  }
  if (!Number.isFinite(project.billed_to_date) || project.billed_to_date < 0) {
    return err(
      "INVALID_INPUT",
      `Fixed-fee project "${project.id}" has invalid billed_to_date.`,
      { project_id: project.id, field: "billed_to_date" }
    );
  }

  const expectedBilledCents = roundPercentOfAmount(
    project.fee,
    project.percent_complete_billed
  );
  const billedCents = amountToCents(project.billed_to_date);
  if (billedCents !== expectedBilledCents) {
    return err(
      "INVALID_INPUT",
      `Fixed-fee project "${project.id}" billed_to_date does not match fee × percent_complete_billed.`,
      { project_id: project.id, field: "billed_to_date" }
    );
  }

  const earnedCents = roundPercentOfAmount(project.fee, project.percent_complete_current);
  const deltaCents = earnedCents - billedCents;

  if (deltaCents === 0n) {
    return ok(null);
  }

  const amount = centsToAmount(deltaCents);
  const label =
    project.percent_complete_current < project.percent_complete_billed
      ? `Fixed fee progress credit (${project.percent_complete_billed}% -> ${project.percent_complete_current}%)`
      : `Fixed fee progress billing (${project.percent_complete_billed}% -> ${project.percent_complete_current}%)`;

  return ok({
    source_id: project.id,
    kind: "fixed_fee",
    description: label,
    quantity: 1,
    rate: amount,
    amount,
    taxable: false
  });
}

/**
 * Computes invoice sales tax once on the sum of printed taxable line amounts:
 * `roundHalfUpToCents(sum(printed taxable amounts) * tax.rate_pct / 100)`.
 *
 * Computing tax on the taxable subtotal prevents per-line penny drift across
 * multiple taxable expenses while keeping printed invoice totals exact.
 *
 * @param lines - Client-visible `InvoiceLine` array with printed 2 dp amounts.
 * @param taxConfig - Workspace sales tax configuration.
 * @returns Exact tax amount in integer `Cents`.
 */
export function computeInvoiceTax(
  lines: readonly InvoiceLine[],
  taxConfig: TaxConfig
): Cents {
  const taxableSubtotalCents = sumCents(
    lines
      .filter((line) => line.taxable)
      .map((line) => amountToCents(line.amount))
  );

  if (taxableSubtotalCents === 0n || taxConfig.rate_pct === 0) {
    return 0n;
  }

  const exactTax = divDecimalByPowerOf10(
    mulDecimal(centsToDecimal(taxableSubtotalCents), parseDecimal(taxConfig.rate_pct)),
    2
  );
  return roundHalfUpToCents(exactTax);
}

/**
 * Computes post-tax automatic retainer application strictly governed by
 * `client.retainer_auto_apply` (Assumption A16).
 *
 * Returns `min(client.retainer_balance, invoiceTotalCents)` when
 * `client.retainer_auto_apply === true`, `retainer_balance > 0`, and
 * `invoiceTotalCents > 0`; otherwise returns `0n`. Never applies to negative
 * or zero credit invoices.
 *
 * @param client - Client owning `retainer_balance` and `retainer_auto_apply`.
 * @param invoiceTotalCents - Post-tax invoice total in exact integer `Cents`.
 * @returns Retainer amount applied in exact integer `Cents`.
 */
export function computeRetainerApplied(
  client: Client,
  invoiceTotalCents: Cents
): Cents {
  if (client.retainer_auto_apply !== true || invoiceTotalCents <= 0n) {
    return 0n;
  }
  const balanceCents = maxCents(0n, amountToCents(client.retainer_balance ?? 0));
  if (balanceCents === 0n) {
    return 0n;
  }
  return minCents(balanceCents, invoiceTotalCents);
}

/**
 * Verifies the printed invoice reconciliation invariants in exact integer cents:
 * - `subtotal === sum(lines[i].amount)`
 * - `total === subtotal + tax`
 * - `amount_due === total - retainer_applied`
 * - `0 <= retainer_applied <= max(0, total)`
 *
 * @param invoice - Invoice totals and printed lines to verify.
 * @returns `true` if every printed invariant holds to the exact cent.
 */
export function verifyInvoiceReconciliation(
  invoice: Pick<
    Invoice,
    "lines" | "subtotal" | "tax" | "total" | "retainer_applied" | "amount_due"
  >
): boolean {
  const lineSumCents = sumCents(
    invoice.lines.map((line) => amountToCents(line.amount))
  );
  const subtotalCents = amountToCents(invoice.subtotal);
  const taxCents = amountToCents(invoice.tax);
  const totalCents = amountToCents(invoice.total);
  const retainerCents = amountToCents(invoice.retainer_applied);
  const amountDueCents = amountToCents(invoice.amount_due);

  if (lineSumCents !== subtotalCents) {
    return false;
  }
  if (subtotalCents + taxCents !== totalCents) {
    return false;
  }
  if (totalCents - retainerCents !== amountDueCents) {
    return false;
  }
  if (retainerCents < 0n || retainerCents > maxCents(0n, totalCents)) {
    return false;
  }
  return true;
}
