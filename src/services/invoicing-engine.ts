/**
 * Embeddable, transport-agnostic facade for the Ledgerline Invoicing Engine.
 *
 * Host platforms, automated test suites, and the console JSON CLI all interact
 * with the engine exclusively through `InvoicingEngine` so domain logic stays
 * decoupled from transport and storage concerns (Assumption A23).
 */

import { ok, type ServiceResult } from "../domain/errors.js";
import type {
  DraftInvoiceOutcome,
  DraftInvoiceRequest,
  GetDraftRequest,
  GetDraftResponse,
  GetInvoiceRequest,
  GetInvoiceResponse,
  ListDraftsRequest,
  ListDraftsResponse,
  ListJournalEntriesRequest,
  ListJournalEntriesResponse,
  PostInvoiceRequest,
  PostInvoiceResponse,
  WorkspaceData
} from "../domain/types.js";
import { InMemoryInvoicingStore } from "../store/in-memory-store.js";
import type { InvoicingStore } from "../store/invoicing-store.js";
import { DraftInvoiceService } from "./draft-invoice-service.js";
import { PostInvoiceService } from "./post-invoice-service.js";

/** Primary public entry point for the Ledgerline Invoicing Engine. */
export class InvoicingEngine {
  private readonly draftService: DraftInvoiceService;
  private readonly postService: PostInvoiceService;

  /**
   * Initializes an `InvoicingEngine` over any `InvoicingStore` implementation.
   *
   * @param store - Storage repository backing the engine.
   */
  public constructor(private readonly store: InvoicingStore) {
    this.draftService = new DraftInvoiceService(store);
    this.postService = new PostInvoiceService(store, this.draftService);
  }

  /**
   * Validates a `WorkspaceData` JSON payload, seeds an in-memory store, and
   * returns a ready-to-use `InvoicingEngine` instance.
   *
   * @param data - Parsed workspace JSON (such as `fixture.json`).
   * @returns `ServiceResult<InvoicingEngine>` or `INVALID_WORKSPACE_DATA` error.
   */
  public static fromJson(data: WorkspaceData): ServiceResult<InvoicingEngine> {
    const storeResult = InMemoryInvoicingStore.fromWorkspaceData(data);
    if (!storeResult.ok) {
      return storeResult;
    }
    return ok(new InvoicingEngine(storeResult.data));
  }

  /**
   * Generates or replaces a `draft` invoice for the requested project and
   * inclusive date range.
   *
   * @param request - Draft invoice request payload.
   * @returns `ServiceResult<DraftInvoiceOutcome>`.
   */
  public draftInvoice(
    request: DraftInvoiceRequest
  ): ServiceResult<DraftInvoiceOutcome> {
    return this.draftService.draftInvoice(request);
  }

  /**
   * Lists all saved `draft` invoices (excluding `posted` and `voided`) as
   * compact summaries dynamically recalculated against live store state.
   *
   * @param request - Optional filter specifying `project_id`.
   * @returns `ServiceResult<ListDraftsResponse>`.
   */
  public listDrafts(
    request?: ListDraftsRequest
  ): ServiceResult<ListDraftsResponse> {
    return this.draftService.listDrafts(request);
  }

  /**
   * Retrieves a single saved `draft` invoice by ID with full itemized lines,
   * dynamically recalculated against live store state.
   *
   * @param request - Lookup request specifying `invoice_id`.
   * @returns `ServiceResult<GetDraftResponse>`.
   */
  public getDraft(request: GetDraftRequest): ServiceResult<GetDraftResponse> {
    return this.draftService.getDraft(request);
  }

  /**
   * Posts a saved `draft` invoice into an open accounting period, producing
   * balanced double-entry journal entries against the chart of accounts and
   * atomically updating invoice, source entry, project, and client balances.
   *
   * @param request - Posting request specifying `invoice_id` and optional `posting_date`.
   * @returns `ServiceResult<PostInvoiceResponse>`.
   */
  public postInvoice(
    request: PostInvoiceRequest
  ): ServiceResult<PostInvoiceResponse> {
    return this.postService.postInvoice(request);
  }

  /**
   * Retrieves any invoice (`draft`, `posted`, or `voided`) by ID.
   * Posted and voided invoices return their immutable snapshot; drafts return
   * live-recalculated figures matching `getDraft`.
   *
   * @param request - Lookup request specifying `invoice_id`.
   * @returns `ServiceResult<GetInvoiceResponse>`.
   */
  public getInvoice(
    request: GetInvoiceRequest
  ): ServiceResult<GetInvoiceResponse> {
    return this.postService.getInvoice(request);
  }

  /**
   * Lists general ledger journal entries in deterministic ledger order,
   * optionally filtered by `source` invoice ID.
   *
   * @param request - Optional filter specifying `source`.
   * @returns `ServiceResult<ListJournalEntriesResponse>`.
   */
  public listJournalEntries(
    request?: ListJournalEntriesRequest
  ): ServiceResult<ListJournalEntriesResponse> {
    return this.postService.listJournalEntries(request);
  }
}
