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
  ListDraftsRequest,
  ListDraftsResponse,
  WorkspaceData
} from "../domain/types.js";
import { InMemoryInvoicingStore } from "../store/in-memory-store.js";
import type { InvoicingStore } from "../store/invoicing-store.js";
import { DraftInvoiceService } from "./draft-invoice-service.js";

/** Primary public entry point for the Ledgerline Invoicing Engine. */
export class InvoicingEngine {
  private readonly draftService: DraftInvoiceService;

  /**
   * Initializes an `InvoicingEngine` over any `InvoicingStore` implementation.
   *
   * @param store - Storage repository backing the engine.
   */
  public constructor(private readonly store: InvoicingStore) {
    this.draftService = new DraftInvoiceService(store);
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
}
