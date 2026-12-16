/**
 * Narrow, transport- and storage-agnostic repository interface for the
 * Ledgerline Invoicing Engine.
 *
 * MVP uses `InMemoryInvoicingStore` strictly in memory (Constitution Principle I).
 * A future host platform can supply an alternative implementation without
 * rewriting any domain billing service.
 */

import type {
  Account,
  AccountingPeriod,
  Client,
  Employee,
  Expense,
  Invoice,
  IsoDate,
  JournalEntry,
  PostInvoiceCommitPayload,
  Project,
  TaxConfig,
  TimeEntry,
  WorkspaceMeta
} from "../domain/types.js";

/** Result returned when persisting a new project draft into the store. */
export interface SaveDraftResult {
  /** ID of a prior open `draft` for the same project that was superseded, if any. */
  replacedDraftId: string | null;
}

/** Storage contract consumed by `DraftInvoiceService` and future engine services. */
export interface InvoicingStore {
  /** Returns workspace metadata (`today`, `currency`). */
  getMeta(): WorkspaceMeta;

  /** Returns workspace sales tax configuration. */
  getTaxConfig(): TaxConfig;

  /** Looks up a client by ID, or returns `undefined` if not found. */
  getClientById(clientId: string): Client | undefined;

  /** Looks up a project by ID, or returns `undefined` if not found. */
  getProjectById(projectId: string): Project | undefined;

  /** Looks up an employee by ID, or returns `undefined` if not found. */
  getEmployeeById(employeeId: string): Employee | undefined;

  /** Returns all time entries belonging to the given project. */
  getTimeEntriesByProject(projectId: string): TimeEntry[];

  /** Returns all expenses belonging to the given project. */
  getExpensesByProject(projectId: string): Expense[];

  /** Allocates the next sequential invoice identifier (e.g., `"INV-1042"`). */
  allocateNextInvoiceId(): string;

  /**
   * Saves a `draft` invoice and removes any pre-existing open `draft` invoice
   * for the same `project_id`, guaranteeing at most one open draft per project.
   */
  saveOrReplaceProjectDraft(draft: Invoice): SaveDraftResult;

  /**
   * Lists all saved invoices with `status === "draft"`, optionally filtered by
   * `projectId`, ordered deterministically by `id`.
   */
  listDraftInvoices(projectId?: string): Invoice[];

  /** Looks up any invoice (draft, posted, or voided) by ID. */
  getInvoiceById(invoiceId: string): Invoice | undefined;

  /** Returns all configured accounting periods. */
  getAccountingPeriods(): AccountingPeriod[];

  /**
   * Finds the accounting period whose inclusive `[start, end]` range contains `date`,
   * or returns `undefined` if no configured period covers `date`.
   */
  findAccountingPeriodForDate(date: IsoDate): AccountingPeriod | undefined;

  /** Returns all configured accounts in the chart of accounts. */
  getChartOfAccounts(): Account[];

  /** Looks up an account in the chart of accounts by account number. */
  getAccountByNumber(accountNumber: string): Account | undefined;

  /**
   * Lists journal entries in deterministic ledger insertion order, optionally
   * filtered by `source` invoice identifier.
   */
  listJournalEntries(source?: string): JournalEntry[];

  /** Returns `true` if a journal entry with the given ID already exists in the ledger. */
  hasJournalEntryId(journalEntryId: string): boolean;

  /**
   * Atomically commits a finalized `posted` invoice, its balanced journal entries,
   * source time-entry/expense `billed` transitions, project billed balance updates,
   * and updated client retainer balance in a single store transaction.
   */
  commitPostedInvoice(commit: PostInvoiceCommitPayload): void;
}
