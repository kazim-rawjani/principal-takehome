/**
 * Transport-agnostic application service for posting draft invoices into open
 * accounting periods, generating balanced journal entries against the chart of
 * accounts, and inspecting posted invoices and ledger journals (`002-post-invoice`).
 *
 * Every validation and invariant check executes BEFORE invoking
 * `store.commitPostedInvoice(...)`, guaranteeing strict atomicity with zero
 * partial state changes on failure.
 */

import { err, ok, type ServiceResult } from "../domain/errors.js";
import type {
  BillingPeriod,
  FixedFeeProjectPostUpdate,
  GetInvoiceRequest,
  GetInvoiceResponse,
  HourlyProjectPostUpdate,
  Invoice,
  ListJournalEntriesRequest,
  ListJournalEntriesResponse,
  PostInvoiceCommitPayload,
  PostInvoiceRequest,
  PostInvoiceResponse
} from "../domain/types.js";
import { isValidIsoDate } from "../lib/dates.js";
import { amountToCents, centsToAmount, sumCents } from "../lib/money.js";
import type { InvoicingStore } from "../store/invoicing-store.js";
import { DraftInvoiceService } from "./draft-invoice-service.js";
import {
  buildPostingJournalEntries,
  verifyJournalEntryBalanced,
  verifyPostedInvoiceReconciliation
} from "./journal-builder-service.js";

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

/** Application service responsible for Feature `002-post-invoice` workflows. */
export class PostInvoiceService {
  /**
   * Creates a `PostInvoiceService` backed by the provided `InvoicingStore`
   * and sharing `DraftInvoiceService`'s live calculation pipeline.
   *
   * @param store - Storage repository (in-memory for MVP; host-swappable).
   * @param draftService - Shared draft computation service for live recalculation.
   */
  public constructor(
    private readonly store: InvoicingStore,
    private readonly draftService: DraftInvoiceService
  ) {}

  /**
   * Posts a saved `draft` invoice into an open accounting period.
   *
   * Execution pipeline (strictly atomic — zero mutations on any error):
   * 1. Validate request shape, invoice existence, and `"draft"` status.
   * 2. Validate resolved posting date (`posting_date ?? draft.invoice_date`) and
   *    verify it falls within an `"open"` accounting period (never `"closed"`).
   * 3. Recalculate lines, Bill Max overage, tax, retainer, and totals against
   *    live store state (`DraftInvoiceService.computeLiveDraftInvoice`), rejecting
   *    with `EMPTY_DRAFT` if zero billable lines remain.
   * 4. Build balanced double-entry journal entries (`JE-<suffix>-1` and optional
   *    retainer `JE-<suffix>-2`), validate every account against `chart_of_accounts`,
   *    verify unique journal entry IDs, and assert all reconciliation invariants.
   * 5. Atomically commit via `store.commitPostedInvoice(...)`.
   *
   * @param request - JSON request identifying `invoice_id` and optional `posting_date`.
   * @returns `ServiceResult<PostInvoiceResponse>` containing the posted invoice and journal entries.
   */
  public postInvoice(
    request: PostInvoiceRequest
  ): ServiceResult<PostInvoiceResponse> {
    if (
      !request ||
      typeof request !== "object" ||
      typeof request.invoice_id !== "string" ||
      request.invoice_id.trim().length === 0
    ) {
      return err("INVALID_INPUT", "invoice_id must be a non-empty string.");
    }

    if (
      request.posting_date !== undefined &&
      !isValidIsoDate(request.posting_date)
    ) {
      return err(
        "INVALID_DATE",
        `Invalid posting_date: "${String(request.posting_date)}"`,
        { field: "posting_date", value: request.posting_date }
      );
    }

    const existing = this.store.getInvoiceById(request.invoice_id);
    if (!existing) {
      return err(
        "INVOICE_NOT_FOUND",
        `Invoice "${request.invoice_id}" was not found.`,
        { invoice_id: request.invoice_id }
      );
    }

    if (existing.status !== "draft") {
      return err(
        "INVOICE_NOT_DRAFT",
        `Invoice "${request.invoice_id}" has status "${existing.status}" and cannot be posted.`,
        { invoice_id: request.invoice_id, status: existing.status }
      );
    }

    if (!isReviewableBillingPeriod(existing.billing_period)) {
      return err(
        "INVALID_INPUT",
        `Draft invoice "${existing.id}" is missing a valid billing_period and cannot be posted.`,
        { invoice_id: existing.id, field: "billing_period" }
      );
    }

    const postingDate = request.posting_date ?? existing.invoice_date;
    if (!isValidIsoDate(postingDate)) {
      return err(
        "INVALID_DATE",
        `Invalid resolved posting_date: "${String(postingDate)}"`,
        { field: "posting_date", value: postingDate }
      );
    }

    const period = this.store.findAccountingPeriodForDate(postingDate);
    if (!period) {
      return err(
        "ACCOUNTING_PERIOD_NOT_FOUND",
        `Posting date "${postingDate}" does not fall within any configured accounting period.`,
        { posting_date: postingDate }
      );
    }

    if (period.status !== "open") {
      return err(
        "ACCOUNTING_PERIOD_CLOSED",
        `Cannot post invoice "${existing.id}" into closed accounting period "${period.period}" (${postingDate}).`,
        {
          invoice_id: existing.id,
          posting_date: postingDate,
          period: period.period,
          status: period.status
        }
      );
    }

    // Recalculate against live store state so sequential multi-project posting
    // reflects current unbilled entries, project billed totals, and retainer balance.
    const liveDraftResult = this.draftService.computeLiveDraftInvoice(
      existing.project_id,
      existing.billing_period,
      postingDate,
      existing.id
    );
    if (!liveDraftResult.ok) {
      return liveDraftResult;
    }

    const liveDraft = liveDraftResult.data;
    if (liveDraft.lines.length === 0) {
      return err(
        "EMPTY_DRAFT",
        `Draft invoice "${existing.id}" has no remaining billable lines to post.`,
        { invoice_id: existing.id, project_id: existing.project_id }
      );
    }

    const project = this.store.getProjectById(liveDraft.project_id);
    if (!project) {
      return err(
        "PROJECT_NOT_FOUND",
        `Project "${liveDraft.project_id}" was not found.`,
        { project_id: liveDraft.project_id }
      );
    }

    const client = this.store.getClientById(liveDraft.client_id);
    if (!client) {
      return err(
        "CLIENT_NOT_FOUND",
        `Client "${liveDraft.client_id}" was not found.`,
        { client_id: liveDraft.client_id }
      );
    }

    const postedInvoice: Invoice = {
      ...liveDraft,
      invoice_date: postingDate,
      status: "posted"
    };

    const journalEntries = buildPostingJournalEntries(postedInvoice, postingDate);

    // Validate chart-of-accounts membership, entry balance, and unique IDs
    const batchJeIds = new Set<string>();
    for (const je of journalEntries) {
      if (!verifyJournalEntryBalanced(je)) {
        return err(
          "INVALID_INPUT",
          `Generated journal entry "${je.id}" failed double-entry balance validation.`,
          { journal_entry_id: je.id }
        );
      }

      if (this.store.hasJournalEntryId(je.id) || batchJeIds.has(je.id)) {
        return err(
          "JOURNAL_ENTRY_CONFLICT",
          `Journal entry "${je.id}" already exists in the ledger.`,
          { journal_entry_id: je.id, invoice_id: postedInvoice.id }
        );
      }
      batchJeIds.add(je.id);

      for (const line of je.lines) {
        if (!this.store.getAccountByNumber(line.account)) {
          return err(
            "ACCOUNT_NOT_FOUND",
            `Required chart-of-accounts entry "${line.account}" was not found for journal entry "${je.id}".`,
            { account: line.account, journal_entry_id: je.id }
          );
        }
      }
    }

    // Compute exact cent updates for client retainer and project billed balances
    const currentRetainerCents = amountToCents(client.retainer_balance ?? 0);
    const retainerAppliedCents = amountToCents(postedInvoice.retainer_applied);
    if (retainerAppliedCents > currentRetainerCents) {
      return err(
        "INVALID_INPUT",
        `Retainer applied (${postedInvoice.retainer_applied}) exceeds client "${client.id}" balance (${client.retainer_balance ?? 0}).`,
        { client_id: client.id }
      );
    }
    const newClientRetainerBalance = centsToAmount(
      currentRetainerCents - retainerAppliedCents
    );

    const billedTimeEntryIds: string[] = [];
    const billedExpenseIds: string[] = [];
    for (const line of postedInvoice.lines) {
      if (line.kind === "labor" && line.source_id !== null) {
        billedTimeEntryIds.push(line.source_id);
      } else if (line.kind === "expense" && line.source_id !== null) {
        billedExpenseIds.push(line.source_id);
      }
    }

    let hourlyProjectUpdate: HourlyProjectPostUpdate | undefined;
    let fixedFeeProjectUpdate: FixedFeeProjectPostUpdate | undefined;
    let projectBilledDeltaCents = 0n;

    if (project.contract_type === "hourly") {
      const laborLines = postedInvoice.lines.filter((l) => l.kind === "labor");
      const overageLines = postedInvoice.lines.filter(
        (l) => l.kind === "overage_adjustment"
      );
      const netLaborCents =
        sumCents(laborLines.map((l) => amountToCents(l.amount))) +
        sumCents(overageLines.map((l) => amountToCents(l.amount)));

      projectBilledDeltaCents = netLaborCents;
      const newLaborBilledCents =
        amountToCents(project.labor_billed_to_date) + netLaborCents;

      hourlyProjectUpdate = {
        projectId: project.id,
        newLaborBilledToDate: centsToAmount(newLaborBilledCents),
        ...(laborLines.length > 0
          ? {
              historyEntry: {
                invoice_id: postedInvoice.id,
                labor: centsToAmount(netLaborCents)
              }
            }
          : {})
      };
    } else {
      const fixedFeeLines = postedInvoice.lines.filter((l) => l.kind === "fixed_fee");
      if (fixedFeeLines.length > 0) {
        const fixedFeeDeltaCents = sumCents(
          fixedFeeLines.map((l) => amountToCents(l.amount))
        );
        projectBilledDeltaCents = fixedFeeDeltaCents;
        const newBilledToDateCents =
          amountToCents(project.billed_to_date) + fixedFeeDeltaCents;
        fixedFeeProjectUpdate = {
          projectId: project.id,
          newPercentCompleteBilled: project.percent_complete_current,
          newBilledToDate: centsToAmount(newBilledToDateCents)
        };
      }
    }

    // Final cross-ledger reconciliation guard before mutating store state
    const reconciliation = verifyPostedInvoiceReconciliation({
      invoice: postedInvoice,
      journalEntries,
      projectBilledDelta: centsToAmount(projectBilledDeltaCents),
      clientRetainerDelta: centsToAmount(retainerAppliedCents)
    });
    if (!reconciliation.reconciled) {
      return err(
        "INVALID_INPUT",
        `Posted invoice "${postedInvoice.id}" failed cross-ledger reconciliation: ${reconciliation.discrepancies.join("; ")}`,
        { invoice_id: postedInvoice.id, discrepancies: reconciliation.discrepancies }
      );
    }

    const commitPayload: PostInvoiceCommitPayload = {
      postedInvoice,
      journalEntries,
      billedTimeEntryIds,
      billedExpenseIds,
      clientId: client.id,
      newClientRetainerBalance,
      ...(hourlyProjectUpdate ? { hourlyProjectUpdate } : {}),
      ...(fixedFeeProjectUpdate ? { fixedFeeProjectUpdate } : {})
    };

    this.store.commitPostedInvoice(commitPayload);

    return ok({
      invoice: postedInvoice,
      journal_entries: journalEntries
    });
  }

  /**
   * Retrieves any invoice (`draft`, `posted`, or `voided`) by ID.
   *
   * - `posted` and `voided` invoices return their immutable frozen snapshot.
   * - `draft` invoices dynamically recalculate against live store state
   *   (identical to `DraftInvoiceService.getDraft`) so both lookup paths always agree.
   *
   * @param request - Lookup request specifying `invoice_id`.
   * @returns `ServiceResult<GetInvoiceResponse>` or `INVOICE_NOT_FOUND`.
   */
  public getInvoice(
    request: GetInvoiceRequest
  ): ServiceResult<GetInvoiceResponse> {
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
        "INVOICE_NOT_FOUND",
        `Invoice "${request.invoice_id}" was not found.`,
        { invoice_id: request.invoice_id }
      );
    }

    if (found.status === "draft") {
      if (!isReviewableBillingPeriod(found.billing_period)) {
        return err(
          "INVALID_INPUT",
          `Draft invoice "${found.id}" is missing a valid billing_period and cannot be reviewed.`,
          { invoice_id: found.id, field: "billing_period" }
        );
      }
      const liveDraft = this.draftService.computeLiveDraftInvoice(
        found.project_id,
        found.billing_period,
        found.invoice_date,
        found.id
      );
      if (!liveDraft.ok) {
        return liveDraft;
      }
      return ok({ invoice: liveDraft.data });
    }

    return ok({ invoice: found });
  }

  /**
   * Lists journal entries in deterministic ledger insertion order, optionally
   * filtered by `source` invoice identifier (e.g., `"INV-1042"`).
   *
   * @param request - Optional filter payload containing `source`.
   * @returns `ServiceResult<ListJournalEntriesResponse>`.
   */
  public listJournalEntries(
    request?: ListJournalEntriesRequest
  ): ServiceResult<ListJournalEntriesResponse> {
    if (
      request !== undefined &&
      (typeof request !== "object" || request === null)
    ) {
      return err(
        "INVALID_INPUT",
        "listJournalEntries request must be a JSON object when provided."
      );
    }
    if (
      request?.source !== undefined &&
      (typeof request.source !== "string" || request.source.trim().length === 0)
    ) {
      return err("INVALID_INPUT", "source filter must be a non-empty string.");
    }

    return ok({
      journal_entries: this.store.listJournalEntries(request?.source)
    });
  }
}
