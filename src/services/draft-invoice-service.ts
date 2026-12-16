/**
 * Transport-agnostic application service for drafting, listing, and reviewing
 * project invoices (`001-draft-invoice`).
 *
 * Drafting is strictly non-mutating on source billing records (`TimeEntry`,
 * `Expense`, `Client.retainer_balance`, `Project.labor_billed_to_date`,
 * `Project.billed_to_date`). Only the in-memory `draft` invoice collection is
 * updated when a draft with billable items is saved, and `listDrafts` /
 * `getDraft` dynamically recalculate from live store state on every read.
 */

import { err, ok, type ServiceResult } from "../domain/errors.js";
import type {
  BillingPeriod,
  DraftInvoiceOutcome,
  DraftInvoiceRequest,
  DraftInvoiceSummary,
  GetDraftRequest,
  GetDraftResponse,
  Invoice,
  InvoiceLine,
  IsoDate,
  ListDraftsRequest,
  ListDraftsResponse
} from "../domain/types.js";
import { isDateInRange, isValidIsoDate, validateDateRange } from "../lib/dates.js";
import { amountToCents, centsToAmount, sumCents } from "../lib/money.js";
import type { InvoicingStore } from "../store/invoicing-store.js";
import {
  computeBillMaxOverage,
  computeInvoiceTax,
  computeRetainerApplied,
  priceExpenseLine,
  priceFixedFeeProgress,
  priceLaborLine,
  verifyInvoiceReconciliation
} from "./line-pricing-service.js";

function compareByDateThenId(
  a: { date: string; id: string },
  b: { date: string; id: string }
): number {
  const dateCmp = a.date.localeCompare(b.date);
  return dateCmp !== 0 ? dateCmp : a.id.localeCompare(b.id);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPercentageInRange(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isReviewableBillingPeriod(
  period: BillingPeriod | undefined
): period is BillingPeriod {
  return (
    period !== undefined &&
    isValidIsoDate(period.start_date) &&
    isValidIsoDate(period.end_date) &&
    period.start_date <= period.end_date
  );
}

/** Application service responsible for Feature `001-draft-invoice` workflows. */
export class DraftInvoiceService {
  /**
   * Creates a `DraftInvoiceService` backed by the provided `InvoicingStore`.
   *
   * @param store - Storage repository (in-memory for MVP; host-swappable).
   */
  public constructor(private readonly store: InvoicingStore) {}

  /**
   * Generates a `draft` invoice for a project over an inclusive billing period
   * `[start_date, end_date]`.
   *
   * - Supports both `hourly` (with optional labor-only Bill Max overage) and
   *   `fixed_fee` (positive progress or downward revision credit) projects,
   *   plus unbilled reimbursable expenses on either contract type.
   * - Applies client retainer post-tax solely when `client.retainer_auto_apply === true`
   *   and `total > 0`.
   * - Returns `{ outcome: "no_billable_items", ... }` without modifying any
   *   existing open draft when nothing is billable.
   * - Replaces any pre-existing open `draft` for the same project when billable
   *   items exist, allocating a fresh sequential invoice ID.
   * - Never mutates `TimeEntry`, `Expense`, `Client`, or `Project` records.
   *
   * @param request - JSON request identifying `project_id`, date range, and optional `invoice_date`.
   * @returns `ServiceResult<DraftInvoiceOutcome>` with either the created draft or empty outcome.
   */
  public draftInvoice(
    request: DraftInvoiceRequest
  ): ServiceResult<DraftInvoiceOutcome> {
    if (!request || typeof request !== "object") {
      return err("INVALID_INPUT", "Draft invoice request must be a JSON object.");
    }
    if (
      typeof request.project_id !== "string" ||
      request.project_id.trim().length === 0
    ) {
      return err("INVALID_INPUT", "project_id must be a non-empty string.");
    }

    const periodResult = validateDateRange(request.start_date, request.end_date);
    if (!periodResult.ok) {
      return periodResult;
    }
    const billingPeriod = periodResult.data;

    const meta = this.store.getMeta();
    const invoiceDate = request.invoice_date ?? meta.today;
    if (!isValidIsoDate(invoiceDate)) {
      return err(
        "INVALID_DATE",
        `Invalid invoice_date: "${String(request.invoice_date)}"`,
        { field: "invoice_date", value: request.invoice_date }
      );
    }

    // Compute against live store state before allocating an invoice ID so
    // validation errors and empty drafts do not consume sequence numbers.
    const previewResult = this.computeLiveDraftInvoice(
      request.project_id,
      billingPeriod,
      invoiceDate,
      "PREVIEW"
    );
    if (!previewResult.ok) {
      return previewResult;
    }

    if (previewResult.data.lines.length === 0) {
      return ok({
        outcome: "no_billable_items",
        project_id: request.project_id,
        billing_period: billingPeriod,
        message: `No unbilled items or fixed-fee progress delta found for ${request.project_id} in ${billingPeriod.start_date}..${billingPeriod.end_date}.`
      });
    }

    const invoiceId = this.store.allocateNextInvoiceId();
    const draft: Invoice = {
      ...previewResult.data,
      id: invoiceId
    };

    const { replacedDraftId } = this.store.saveOrReplaceProjectDraft(draft);

    return ok({
      outcome: "drafted",
      replaced_draft_id: replacedDraftId,
      invoice: draft
    });
  }

  /**
   * Lists all saved `draft` invoices (excluding `posted` and `voided`) as
   * compact `DraftInvoiceSummary` objects ordered by `id`.
   *
   * Each summary is dynamically recalculated from live store state on every
   * read while preserving the draft's `id`, `invoice_date`, and `billing_period`.
   *
   * @param request - Optional filter containing `project_id`.
   * @returns `ServiceResult<ListDraftsResponse>` with live-recalculated summaries.
   */
  public listDrafts(
    request?: ListDraftsRequest
  ): ServiceResult<ListDraftsResponse> {
    if (request !== undefined && (typeof request !== "object" || request === null)) {
      return err("INVALID_INPUT", "listDrafts request must be a JSON object when provided.");
    }
    if (
      request?.project_id !== undefined &&
      (typeof request.project_id !== "string" || request.project_id.trim().length === 0)
    ) {
      return err("INVALID_INPUT", "project_id filter must be a non-empty string.");
    }

    const savedDrafts = this.store.listDraftInvoices(request?.project_id);
    const meta = this.store.getMeta();
    const summaries: DraftInvoiceSummary[] = [];

    for (const saved of savedDrafts) {
      if (!isReviewableBillingPeriod(saved.billing_period)) {
        return err(
          "INVALID_INPUT",
          `Draft "${saved.id}" is missing a valid billing_period and cannot be recalculated.`,
          { invoice_id: saved.id, field: "billing_period" }
        );
      }

      const recalc = this.computeLiveDraftInvoice(
        saved.project_id,
        saved.billing_period,
        saved.invoice_date,
        saved.id
      );
      if (!recalc.ok) {
        return recalc;
      }
      const liveDraft = recalc.data;

      summaries.push({
        id: liveDraft.id,
        project_id: liveDraft.project_id,
        client_id: liveDraft.client_id,
        invoice_date: liveDraft.invoice_date,
        billing_period: liveDraft.billing_period ?? {
          start_date: liveDraft.invoice_date,
          end_date: liveDraft.invoice_date
        },
        currency: liveDraft.currency ?? meta.currency,
        subtotal: liveDraft.subtotal,
        tax: liveDraft.tax,
        total: liveDraft.total,
        retainer_applied: liveDraft.retainer_applied,
        amount_due: liveDraft.amount_due,
        line_count: liveDraft.lines.length
      });
    }

    return ok({ drafts: summaries });
  }

  /**
   * Retrieves a single saved `draft` invoice by ID with full itemized lines,
   * dynamically recalculated from live store state for pre-post review.
   *
   * @param request - Request identifying `invoice_id`.
   * @returns `ServiceResult<GetDraftResponse>` or `DRAFT_NOT_FOUND` / `INVOICE_NOT_DRAFT`.
   */
  public getDraft(request: GetDraftRequest): ServiceResult<GetDraftResponse> {
    if (
      !request ||
      typeof request !== "object" ||
      typeof request.invoice_id !== "string" ||
      request.invoice_id.trim().length === 0
    ) {
      return err("INVALID_INPUT", "invoice_id must be a non-empty string.");
    }

    const found = this.store.getInvoiceById(request.invoice_id);
    if (!found) {
      return err(
        "DRAFT_NOT_FOUND",
        `Draft invoice "${request.invoice_id}" was not found.`,
        { invoice_id: request.invoice_id }
      );
    }

    if (found.status !== "draft") {
      return err(
        "INVOICE_NOT_DRAFT",
        `Invoice "${request.invoice_id}" has status "${found.status}" and is not a draft.`,
        { invoice_id: request.invoice_id, status: found.status }
      );
    }

    if (!isReviewableBillingPeriod(found.billing_period)) {
      return err(
        "INVALID_INPUT",
        `Draft "${found.id}" is missing a valid billing_period and cannot be reviewed.`,
        { invoice_id: found.id, field: "billing_period" }
      );
    }

    const recalc = this.computeLiveDraftInvoice(
      found.project_id,
      found.billing_period,
      found.invoice_date,
      found.id
    );
    if (!recalc.ok) {
      return recalc;
    }

    return ok({ invoice: recalc.data });
  }

  /**
   * Pure calculation pipeline shared across `draftInvoice`, `listDrafts`,
   * `getDraft`, and `PostInvoiceService`. Reads live workspace state without
   * mutating any records.
   *
   * @param projectId - Project identifier.
   * @param billingPeriod - Inclusive `[start_date, end_date]` billing window.
   * @param invoiceDate - Effective invoice or posting date (`YYYY-MM-DD`).
   * @param invoiceId - Invoice identifier assigned to the computed draft snapshot.
   * @returns `ServiceResult<Invoice>` with freshly recalculated lines and totals.
   */
  public computeLiveDraftInvoice(
    projectId: string,
    billingPeriod: BillingPeriod,
    invoiceDate: IsoDate,
    invoiceId: string
  ): ServiceResult<Invoice> {
    const project = this.store.getProjectById(projectId);
    if (!project) {
      return err(
        "PROJECT_NOT_FOUND",
        `Project "${projectId}" was not found.`,
        { project_id: projectId }
      );
    }

    const client = this.store.getClientById(project.client_id);
    if (!client) {
      return err(
        "CLIENT_NOT_FOUND",
        `Client "${project.client_id}" for project "${project.id}" was not found.`,
        { client_id: project.client_id, project_id: project.id }
      );
    }

    if (
      client.retainer_balance !== undefined &&
      !isNonNegativeFinite(client.retainer_balance)
    ) {
      return err(
        "INVALID_INPUT",
        `Client "${client.id}" has invalid retainer_balance: ${String(client.retainer_balance)}.`,
        { client_id: client.id, field: "retainer_balance" }
      );
    }

    const meta = this.store.getMeta();
    const taxConfig = this.store.getTaxConfig();
    if (!isNonNegativeFinite(taxConfig.rate_pct)) {
      return err(
        "INVALID_INPUT",
        `Workspace tax has invalid rate_pct: ${String(taxConfig.rate_pct)}.`,
        { field: "tax.rate_pct" }
      );
    }

    const lines: InvoiceLine[] = [];

    if (project.contract_type === "hourly") {
      if (!isNonNegativeFinite(project.labor_billed_to_date)) {
        return err(
          "INVALID_INPUT",
          `Hourly project "${project.id}" has invalid labor_billed_to_date: ${String(project.labor_billed_to_date)}.`,
          { project_id: project.id, field: "labor_billed_to_date" }
        );
      }
      if (
        project.bill_max !== undefined &&
        !isNonNegativeFinite(project.bill_max.amount)
      ) {
        return err(
          "INVALID_INPUT",
          `Hourly project "${project.id}" has invalid bill_max.amount: ${String(project.bill_max.amount)}.`,
          { project_id: project.id, field: "bill_max.amount" }
        );
      }

      const eligibleTime = this.store
        .getTimeEntriesByProject(project.id)
        .filter(
          (entry) =>
            entry.status === "unbilled" &&
            isDateInRange(entry.date, billingPeriod)
        )
        .sort(compareByDateThenId);

      const laborLines: InvoiceLine[] = [];
      for (const entry of eligibleTime) {
        if (!isNonNegativeFinite(entry.hours)) {
          return err(
            "INVALID_INPUT",
            `Time entry "${entry.id}" has invalid hours: ${String(entry.hours)}.`,
            { time_entry_id: entry.id, field: "hours" }
          );
        }
        if (
          entry.write_down_pct !== undefined &&
          !isPercentageInRange(entry.write_down_pct)
        ) {
          return err(
            "INVALID_INPUT",
            `Time entry "${entry.id}" has out-of-range write_down_pct: ${String(entry.write_down_pct)}.`,
            { time_entry_id: entry.id, field: "write_down_pct" }
          );
        }

        const employee = this.store.getEmployeeById(entry.employee_id);
        if (!employee) {
          return err(
            "EMPLOYEE_NOT_FOUND",
            `Employee "${entry.employee_id}" referenced by time entry "${entry.id}" was not found.`,
            { employee_id: entry.employee_id, time_entry_id: entry.id }
          );
        }
        if (!isNonNegativeFinite(employee.bill_rate)) {
          return err(
            "INVALID_INPUT",
            `Employee "${employee.id}" has invalid bill_rate: ${String(employee.bill_rate)}.`,
            { employee_id: employee.id, field: "bill_rate" }
          );
        }
        laborLines.push(priceLaborLine(entry, employee, taxConfig));
      }

      lines.push(...laborLines);

      const overageLine = computeBillMaxOverage(project, laborLines);
      if (overageLine !== null) {
        lines.push(overageLine);
      }
    } else {
      const fixedFeeResult = priceFixedFeeProgress(project);
      if (!fixedFeeResult.ok) {
        return fixedFeeResult;
      }
      if (fixedFeeResult.data !== null) {
        lines.push(fixedFeeResult.data);
      }
    }

    const eligibleExpenses = this.store
      .getExpensesByProject(project.id)
      .filter(
        (expense) =>
          expense.status === "unbilled" &&
          isDateInRange(expense.date, billingPeriod)
      )
      .sort(compareByDateThenId);

    for (const expense of eligibleExpenses) {
      if (typeof expense.category !== "string" || expense.category.trim().length === 0) {
        return err(
          "INVALID_INPUT",
          `Expense "${expense.id}" has an invalid category.`,
          { expense_id: expense.id, field: "category" }
        );
      }
      if (!isNonNegativeFinite(expense.cost)) {
        return err(
          "INVALID_INPUT",
          `Expense "${expense.id}" has invalid cost: ${String(expense.cost)}.`,
          { expense_id: expense.id, field: "cost" }
        );
      }
      if (
        expense.markup_pct !== undefined &&
        !isNonNegativeFinite(expense.markup_pct)
      ) {
        return err(
          "INVALID_INPUT",
          `Expense "${expense.id}" has invalid markup_pct: ${String(expense.markup_pct)}.`,
          { expense_id: expense.id, field: "markup_pct" }
        );
      }
      if (
        expense.write_down_pct !== undefined &&
        !isPercentageInRange(expense.write_down_pct)
      ) {
        return err(
          "INVALID_INPUT",
          `Expense "${expense.id}" has out-of-range write_down_pct: ${String(expense.write_down_pct)}.`,
          { expense_id: expense.id, field: "write_down_pct" }
        );
      }
      lines.push(priceExpenseLine(expense, taxConfig));
    }

    const subtotalCents = sumCents(lines.map((line) => amountToCents(line.amount)));
    const taxCents = computeInvoiceTax(lines, taxConfig);
    const totalCents = subtotalCents + taxCents;
    const retainerCents = computeRetainerApplied(client, totalCents);
    const amountDueCents = totalCents - retainerCents;

    const draft: Invoice = {
      id: invoiceId,
      client_id: client.id,
      project_id: project.id,
      invoice_date: invoiceDate,
      billing_period: billingPeriod,
      currency: meta.currency,
      status: "draft",
      lines,
      subtotal: centsToAmount(subtotalCents),
      tax: centsToAmount(taxCents),
      total: centsToAmount(totalCents),
      retainer_applied: centsToAmount(retainerCents),
      amount_due: centsToAmount(amountDueCents),
      payments: []
    };

    if (!verifyInvoiceReconciliation(draft)) {
      return err(
        "INVALID_INPUT",
        `Internal reconciliation invariant failed for draft ${draft.id}.`
      );
    }

    return ok(draft);
  }
}
