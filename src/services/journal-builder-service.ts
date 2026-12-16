/**
 * Pure, exact-cent double-entry journal builder and cross-ledger reconciliation
 * verifier for Feature `002-post-invoice`.
 *
 * All debits and credits are derived exclusively from finalized 2-decimal-place
 * invoice line amounts, printed `tax`, `total`, and `retainer_applied` via
 * `BigInt` integer cents (`src/lib/money.ts`), guaranteeing zero floating-point
 * drift and algebraic double-entry balance across every invoice shape.
 */

import type {
  Invoice,
  IsoDate,
  JournalEntry,
  JournalLine
} from "../domain/types.js";
import {
  amountToCents,
  centsToAmount,
  parseDecimal,
  sumCents,
  type Cents
} from "../lib/money.js";
import { verifyInvoiceReconciliation } from "./line-pricing-service.js";

/** Canonical chart-of-accounts codes used when posting invoices. */
export const POSTING_ACCOUNTS = {
  ACCOUNTS_RECEIVABLE: "1200",
  SALES_TAX_PAYABLE: "2100",
  CLIENT_RETAINERS: "2200",
  UNAPPLIED_CLIENT_CREDITS: "2300",
  FEE_REVENUE_LABOR: "4000",
  REIMBURSABLE_EXPENSE_REVENUE: "4100",
  BILLING_ADJUSTMENTS: "4900"
} as const;

/** Result of checking global trial balance across a set of journal entries. */
export interface TrialBalanceResult {
  balanced: boolean;
  totalDebits: number;
  totalCredits: number;
}

/** Input snapshot for proving cross-ledger reconciliation of one posted invoice. */
export interface PostedInvoiceReconciliationInput {
  invoice: Invoice;
  journalEntries: readonly JournalEntry[];
  /** Change in `project.labor_billed_to_date` (hourly) or `project.billed_to_date` (fixed-fee). */
  projectBilledDelta: number;
  /** Decrease in `client.retainer_balance` (`beforeBalance - afterBalance`). */
  clientRetainerDelta: number;
}

/** Result of running all 7 cross-ledger reconciliation invariants. */
export interface ReconciliationReport {
  reconciled: boolean;
  discrepancies: string[];
}

/**
 * Derives the deterministic journal entry ID prefix from an invoice ID,
 * matching the fixture convention (`"INV-1041"` → `"JE-1041"`).
 *
 * @param invoiceId - Originating invoice identifier.
 * @returns Prefix string used to form `<prefix>-1` and `<prefix>-2`.
 */
export function deriveJournalEntryPrefix(invoiceId: string): string {
  const suffix = invoiceId.startsWith("INV-") ? invoiceId.slice(4) : invoiceId;
  return `JE-${suffix}`;
}

function makeDebitLine(account: string, cents: Cents): JournalLine {
  return { account, debit: centsToAmount(cents), credit: 0 };
}

function makeCreditLine(account: string, cents: Cents): JournalLine {
  return { account, debit: 0, credit: centsToAmount(cents) };
}

/**
 * Constructs balanced double-entry journal entries (`0`, `1`, or `2` entries)
 * from a finalized invoice and resolved open-period posting date.
 *
 * Account mapping (confirmed in `ASSUMPTIONS.md` A9, A15, Q11, Q12):
 * - `labor` + `fixed_fee` lines → `4000` (Cr if positive, Dr if negative)
 * - `overage_adjustment` lines → `4900` (Dr if negative, Cr if positive)
 * - `expense` lines → `4100` (Cr if positive, Dr if negative)
 * - `invoice.tax` → `2100` (Cr if positive)
 * - `invoice.total` → `1200` Dr if positive, `2300` Cr if negative, omitted if zero
 * - `invoice.retainer_applied > 0` → second entry `JE-<suffix>-2` (`2200` Dr / `1200` Cr)
 *
 * Zero-dollar lines are omitted; a pure `$0.00` invoice produces `[]`.
 *
 * @param invoice - Finalized invoice snapshot with reconciled 2 dp totals.
 * @param postingDate - Validated ISO posting date (`YYYY-MM-DD`).
 * @returns Deterministic array of `0`, `1`, or `2` balanced `JournalEntry` objects.
 */
export function buildPostingJournalEntries(
  invoice: Invoice,
  postingDate: IsoDate
): JournalEntry[] {
  let feeLaborCents = 0n;
  let overageCents = 0n;
  let expenseCents = 0n;

  for (const line of invoice.lines) {
    const lineCents = amountToCents(line.amount);
    if (line.kind === "labor" || line.kind === "fixed_fee") {
      feeLaborCents += lineCents;
    } else if (line.kind === "overage_adjustment") {
      overageCents += lineCents;
    } else if (line.kind === "expense") {
      expenseCents += lineCents;
    }
  }

  const taxCents = amountToCents(invoice.tax);
  const totalCents = amountToCents(invoice.total);
  const retainerCents = amountToCents(invoice.retainer_applied);

  const debitLines: JournalLine[] = [];
  const creditLines: JournalLine[] = [];

  // Balancing asset / client-credit liability side for invoice total
  if (totalCents > 0n) {
    debitLines.push(makeDebitLine(POSTING_ACCOUNTS.ACCOUNTS_RECEIVABLE, totalCents));
  }

  // Contra-revenue adjustments (4900)
  if (overageCents < 0n) {
    debitLines.push(makeDebitLine(POSTING_ACCOUNTS.BILLING_ADJUSTMENTS, -overageCents));
  } else if (overageCents > 0n) {
    creditLines.push(makeCreditLine(POSTING_ACCOUNTS.BILLING_ADJUSTMENTS, overageCents));
  }

  // Fee Revenue - Labor & Fixed Fee (4000)
  if (feeLaborCents < 0n) {
    debitLines.push(makeDebitLine(POSTING_ACCOUNTS.FEE_REVENUE_LABOR, -feeLaborCents));
  } else if (feeLaborCents > 0n) {
    creditLines.push(makeCreditLine(POSTING_ACCOUNTS.FEE_REVENUE_LABOR, feeLaborCents));
  }

  // Reimbursable Expense Revenue (4100)
  if (expenseCents < 0n) {
    debitLines.push(
      makeDebitLine(POSTING_ACCOUNTS.REIMBURSABLE_EXPENSE_REVENUE, -expenseCents)
    );
  } else if (expenseCents > 0n) {
    creditLines.push(
      makeCreditLine(POSTING_ACCOUNTS.REIMBURSABLE_EXPENSE_REVENUE, expenseCents)
    );
  }

  // Sales Tax Payable (2100)
  if (taxCents > 0n) {
    creditLines.push(makeCreditLine(POSTING_ACCOUNTS.SALES_TAX_PAYABLE, taxCents));
  } else if (taxCents < 0n) {
    debitLines.push(makeDebitLine(POSTING_ACCOUNTS.SALES_TAX_PAYABLE, -taxCents));
  }

  // Unapplied Client Credits (2300) when net invoice total is negative
  if (totalCents < 0n) {
    creditLines.push(
      makeCreditLine(POSTING_ACCOUNTS.UNAPPLIED_CLIENT_CREDITS, -totalCents)
    );
  }

  const prefix = deriveJournalEntryPrefix(invoice.id);
  const entries: JournalEntry[] = [];
  const primaryLines = [...debitLines, ...creditLines];

  if (primaryLines.length > 0) {
    entries.push({
      id: `${prefix}-1`,
      date: postingDate,
      source: invoice.id,
      memo: `Post invoice ${invoice.id}`,
      lines: primaryLines
    });
  }

  if (retainerCents > 0n) {
    entries.push({
      id: `${prefix}-2`,
      date: postingDate,
      source: invoice.id,
      memo: `Apply retainer to ${invoice.id}`,
      lines: [
        makeDebitLine(POSTING_ACCOUNTS.CLIENT_RETAINERS, retainerCents),
        makeCreditLine(POSTING_ACCOUNTS.ACCOUNTS_RECEIVABLE, retainerCents)
      ]
    });
  }

  return entries;
}

function isExactCentAmount(value: number): boolean {
  const dec = parseDecimal(value);
  if (dec.scale <= 2) {
    return true;
  }
  const factor = 10n ** BigInt(dec.scale - 2);
  return dec.coef % factor === 0n;
}

/**
 * Verifies that a single `JournalEntry` has at least two valid single-sided
 * positive 2-decimal-place lines and satisfies exact double-entry balance
 * (`sum(debit) === sum(credit)`).
 *
 * @param entry - Journal entry to verify.
 * @returns `true` if strictly valid and balanced to the exact cent.
 */
export function verifyJournalEntryBalanced(entry: JournalEntry): boolean {
  if (!Array.isArray(entry.lines) || entry.lines.length < 2) {
    return false;
  }

  let debitTotal = 0n;
  let creditTotal = 0n;

  for (const line of entry.lines) {
    if (
      typeof line.account !== "string" ||
      line.account.trim().length === 0 ||
      typeof line.debit !== "number" ||
      typeof line.credit !== "number" ||
      !Number.isFinite(line.debit) ||
      !Number.isFinite(line.credit) ||
      line.debit < 0 ||
      line.credit < 0 ||
      !isExactCentAmount(line.debit) ||
      !isExactCentAmount(line.credit)
    ) {
      return false;
    }

    const debitCents = amountToCents(line.debit);
    const creditCents = amountToCents(line.credit);
    const isDebitOnly = debitCents > 0n && creditCents === 0n;
    const isCreditOnly = creditCents > 0n && debitCents === 0n;
    if (!isDebitOnly && !isCreditOnly) {
      return false;
    }

    debitTotal += debitCents;
    creditTotal += creditCents;
  }

  return debitTotal === creditTotal && debitTotal > 0n;
}

/**
 * Verifies full-ledger trial balance across a collection of journal entries:
 * every individual entry is balanced and global debits equal global credits.
 *
 * @param entries - Journal entries in the workspace ledger.
 * @returns Trial balance totals and boolean `balanced` verdict.
 */
export function verifyTrialBalance(
  entries: readonly JournalEntry[]
): TrialBalanceResult {
  let totalDebitsCents = 0n;
  let totalCreditsCents = 0n;
  let allEntriesBalanced = true;

  for (const entry of entries) {
    if (!verifyJournalEntryBalanced(entry)) {
      allEntriesBalanced = false;
    }
    for (const line of entry.lines) {
      totalDebitsCents += amountToCents(line.debit);
      totalCreditsCents += amountToCents(line.credit);
    }
  }

  return {
    balanced: allEntriesBalanced && totalDebitsCents === totalCreditsCents,
    totalDebits: centsToAmount(totalDebitsCents),
    totalCredits: centsToAmount(totalCreditsCents)
  };
}

function netAccountDebitCents(
  account: string,
  entries: readonly JournalEntry[]
): Cents {
  let net = 0n;
  for (const entry of entries) {
    for (const line of entry.lines) {
      if (line.account === account) {
        net += amountToCents(line.debit) - amountToCents(line.credit);
      }
    }
  }
  return net;
}

function netAccountCreditCents(
  account: string,
  entries: readonly JournalEntry[]
): Cents {
  return -netAccountDebitCents(account, entries);
}

/**
 * Verifies all 7 cross-ledger reconciliation invariants from
 * `specs/002-post-invoice/data-model.md` §4 in exact integer cents:
 * 1. Every generated journal entry balances strictly.
 * 2. Printed invoice math (`subtotal`, `tax`, `total`, `retainer_applied`, `amount_due`).
 * 3. `4000` net credit equals sum of `labor` + `fixed_fee` lines.
 * 4. `4900` net debit equals `-sum(overage_adjustment)` lines, and `4000 - 4900` equals project billed delta.
 * 5. `4100` net credit equals sum of `expense` lines; `2100` net credit equals `invoice.tax`.
 * 6. `2200` net debit equals `invoice.retainer_applied` equals `clientRetainerDelta`.
 * 7. Net `1200` (if `total > 0`) or `2300` (if `total < 0`) equals `amount_due` (and both `0` if `total === 0`).
 *
 * @param input - Posted invoice, generated journal entries, and observed balance deltas.
 * @returns Reconciliation report listing any penny discrepancy found.
 */
export function verifyPostedInvoiceReconciliation(
  input: PostedInvoiceReconciliationInput
): ReconciliationReport {
  const { invoice, journalEntries, projectBilledDelta, clientRetainerDelta } = input;
  const discrepancies: string[] = [];

  // 1. Entry balance
  for (const je of journalEntries) {
    if (!verifyJournalEntryBalanced(je)) {
      discrepancies.push(`Journal entry ${je.id} is not strictly balanced.`);
    }
  }

  // 2. Printed invoice math
  if (!verifyInvoiceReconciliation(invoice)) {
    discrepancies.push(`Invoice ${invoice.id} failed printed reconciliation invariants.`);
  }

  // 3 & 4. Fee revenue (4000), Billing Adjustments (4900), and project billed delta
  const expectedFeeLaborCents = sumCents(
    invoice.lines
      .filter((l) => l.kind === "labor" || l.kind === "fixed_fee")
      .map((l) => amountToCents(l.amount))
  );
  const expectedOverageDebitCents = -sumCents(
    invoice.lines
      .filter((l) => l.kind === "overage_adjustment")
      .map((l) => amountToCents(l.amount))
  );

  const actual4000Credit = netAccountCreditCents(
    POSTING_ACCOUNTS.FEE_REVENUE_LABOR,
    journalEntries
  );
  const actual4900Debit = netAccountDebitCents(
    POSTING_ACCOUNTS.BILLING_ADJUSTMENTS,
    journalEntries
  );

  if (actual4000Credit !== expectedFeeLaborCents) {
    discrepancies.push(
      `Account 4000 net credit (${centsToAmount(actual4000Credit)}) !== labor/fixed-fee lines (${centsToAmount(expectedFeeLaborCents)}).`
    );
  }
  if (actual4900Debit !== expectedOverageDebitCents) {
    discrepancies.push(
      `Account 4900 net debit (${centsToAmount(actual4900Debit)}) !== overage adjustment (${centsToAmount(expectedOverageDebitCents)}).`
    );
  }

  const netFeeRevenueCents = actual4000Credit - actual4900Debit;
  const projectDeltaCents = amountToCents(projectBilledDelta);
  if (netFeeRevenueCents !== projectDeltaCents) {
    discrepancies.push(
      `Net fee revenue 4000-4900 (${centsToAmount(netFeeRevenueCents)}) !== project billed delta (${centsToAmount(projectDeltaCents)}).`
    );
  }

  // 5. Expenses (4100) and Sales Tax Payable (2100)
  const expectedExpenseCents = sumCents(
    invoice.lines
      .filter((l) => l.kind === "expense")
      .map((l) => amountToCents(l.amount))
  );
  const actual4100Credit = netAccountCreditCents(
    POSTING_ACCOUNTS.REIMBURSABLE_EXPENSE_REVENUE,
    journalEntries
  );
  if (actual4100Credit !== expectedExpenseCents) {
    discrepancies.push(
      `Account 4100 net credit (${centsToAmount(actual4100Credit)}) !== expense lines (${centsToAmount(expectedExpenseCents)}).`
    );
  }

  const expectedTaxCents = amountToCents(invoice.tax);
  const actual2100Credit = netAccountCreditCents(
    POSTING_ACCOUNTS.SALES_TAX_PAYABLE,
    journalEntries
  );
  if (actual2100Credit !== expectedTaxCents) {
    discrepancies.push(
      `Account 2100 net credit (${centsToAmount(actual2100Credit)}) !== invoice.tax (${centsToAmount(expectedTaxCents)}).`
    );
  }

  // 6. Retainers (2200) vs invoice.retainer_applied vs client balance delta
  const expectedRetainerCents = amountToCents(invoice.retainer_applied);
  const actual2200Debit = netAccountDebitCents(
    POSTING_ACCOUNTS.CLIENT_RETAINERS,
    journalEntries
  );
  const clientDeltaCents = amountToCents(clientRetainerDelta);
  if (actual2200Debit !== expectedRetainerCents) {
    discrepancies.push(
      `Account 2200 net debit (${centsToAmount(actual2200Debit)}) !== invoice.retainer_applied (${centsToAmount(expectedRetainerCents)}).`
    );
  }
  if (clientDeltaCents !== expectedRetainerCents) {
    discrepancies.push(
      `Client retainer delta (${centsToAmount(clientDeltaCents)}) !== invoice.retainer_applied (${centsToAmount(expectedRetainerCents)}).`
    );
  }

  // 7. Receivables (1200) & Unapplied Client Credits (2300) vs amount_due
  const totalCents = amountToCents(invoice.total);
  const amountDueCents = amountToCents(invoice.amount_due);
  const actual1200Debit = netAccountDebitCents(
    POSTING_ACCOUNTS.ACCOUNTS_RECEIVABLE,
    journalEntries
  );
  const actual2300Credit = netAccountCreditCents(
    POSTING_ACCOUNTS.UNAPPLIED_CLIENT_CREDITS,
    journalEntries
  );

  if (totalCents > 0n) {
    if (actual1200Debit !== amountDueCents) {
      discrepancies.push(
        `Account 1200 net debit (${centsToAmount(actual1200Debit)}) !== invoice.amount_due (${centsToAmount(amountDueCents)}).`
      );
    }
    if (actual2300Credit !== 0n) {
      discrepancies.push(
        `Account 2300 net credit (${centsToAmount(actual2300Credit)}) must be 0 for positive invoices.`
      );
    }
  } else if (totalCents < 0n) {
    if (actual2300Credit !== -amountDueCents) {
      discrepancies.push(
        `Account 2300 net credit (${centsToAmount(actual2300Credit)}) !== |invoice.amount_due| (${centsToAmount(-amountDueCents)}).`
      );
    }
    if (actual1200Debit !== 0n) {
      discrepancies.push(
        `Account 1200 net debit (${centsToAmount(actual1200Debit)}) must be 0 for negative invoices.`
      );
    }
  } else {
    if (actual1200Debit !== 0n || actual2300Credit !== 0n) {
      discrepancies.push(
        `Zero-total invoice must have 0 net 1200 (${centsToAmount(actual1200Debit)}) and 0 net 2300 (${centsToAmount(actual2300Credit)}).`
      );
    }
  }

  return {
    reconciled: discrepancies.length === 0,
    discrepancies
  };
}
