/**
 * Canonical JSON-serializable domain types and service DTOs for the
 * Ledgerline Invoicing Engine (`001-draft-invoice`).
 *
 * All types are transport-agnostic so the core engine can be embedded inside
 * a host platform or wrapped behind a public API without modifying domain logic.
 */

/** ISO-8601 calendar date string in `YYYY-MM-DD` format. */
export type IsoDate = string;

/** Workspace metadata loaded from the seed fixture. */
export interface WorkspaceMeta {
  /** Simulated business date (`YYYY-MM-DD`) used when `invoice_date` is omitted. */
  today: IsoDate;
  /** Configurable currency code (e.g., `"USD"`). No FX conversion is performed. */
  currency: string;
}

/** Accounting period status. */
export type AccountingPeriodStatus = "open" | "closed";

/** Accounting period definition preserved for posting and period-close features. */
export interface AccountingPeriod {
  period: string;
  start: IsoDate;
  end: IsoDate;
  status: AccountingPeriodStatus;
}

/** Chart of accounts entry classification. */
export type AccountType =
  | "asset"
  | "liability"
  | "revenue"
  | "contra_revenue"
  | "expense";

/** Chart of accounts record. */
export interface Account {
  number: string;
  name: string;
  type: AccountType;
}

/** Line categories eligible for sales tax configuration. */
export type TaxableCategory = "labor" | "expense";

/** Sales tax configuration for the workspace jurisdiction. */
export interface TaxConfig {
  /** Non-negative percentage (e.g., `8.25` for 8.25%). */
  rate_pct: number;
  /** Categories to which sales tax applies (e.g., `["expense"]`). */
  applies_to: TaxableCategory[];
  note?: string;
}

/** Billed client entity owning retainer balance and auto-apply policy. */
export interface Client {
  id: string;
  name: string;
  /** Non-negative 2-decimal-place retainer balance; defaults to `0` when omitted. Never mutated by drafting. */
  retainer_balance?: number;
  /**
   * Sole governing flag for automatic retainer application across all of this
   * client's projects. Defaults to `false` when omitted.
   */
  retainer_auto_apply?: boolean;
}

/** Staff member with a standard hourly billing rate. */
export interface Employee {
  id: string;
  name: string;
  /** Non-negative hourly billing rate. */
  bill_rate: number;
}

/** Historical labor billing record on an hourly project. */
export interface BilledHistoryEntry {
  through?: IsoDate;
  invoice_id?: string;
  labor: number;
}

/** Labor-only not-to-exceed cap on an hourly project. */
export interface LaborBillMax {
  /** Non-negative maximum cumulative labor amount. */
  amount: number;
  applies_to: "labor";
}

/** Common attributes shared across project contract types. */
interface BaseProject {
  id: string;
  name: string;
  client_id: string;
}

/** Hourly time-and-expense project with optional labor-only Bill Max cap. */
export interface HourlyProject extends BaseProject {
  contract_type: "hourly";
  bill_max?: LaborBillMax;
  /** Non-negative cumulative labor billed prior to open drafts. */
  labor_billed_to_date: number;
  billed_history?: BilledHistoryEntry[];
}

/** Fixed-fee engagement billed by percent complete. */
export interface FixedFeeProject extends BaseProject {
  contract_type: "fixed_fee";
  /** Non-negative total contract fee. */
  fee: number;
  /** Previously billed completion percentage in `[0, 100]`. */
  percent_complete_billed: number;
  /** Cumulative fixed fee previously billed. */
  billed_to_date: number;
  /** Current authoritative completion percentage in `[0, 100]`. */
  percent_complete_current: number;
  percent_complete_set_by?: string;
}

/** Discriminated union of supported project contract types. */
export type Project = HourlyProject | FixedFeeProject;

/** Billing lifecycle status of a time entry or expense. */
export type BillableEntryStatus = "unbilled" | "billed";

/** Time entry recorded against a project by an employee. */
export interface TimeEntry {
  id: string;
  date: IsoDate;
  project_id: string;
  employee_id: string;
  /** Non-negative hours worked; full decimal precision preserved during pricing. */
  hours: number;
  description: string;
  status: BillableEntryStatus;
  /** Optional write-down percentage in `[0, 100]`; defaults to `0`. */
  write_down_pct?: number;
  /** Set only when posted on an invoice; never mutated by drafting. */
  invoice_id?: string;
}

/** Reimbursable expense recorded against a project. */
export interface Expense {
  id: string;
  date: IsoDate;
  project_id: string;
  category: string;
  /** Non-negative base cost. */
  cost: number;
  /** Optional non-negative markup percentage; defaults to `0`. */
  markup_pct?: number;
  /** Optional write-down percentage in `[0, 100]`; defaults to `0`. */
  write_down_pct?: number;
  status: BillableEntryStatus;
  /** Set only when posted on an invoice; never mutated by drafting. */
  invoice_id?: string;
}

/** Inclusive date window `[start_date, end_date]` for drafting an invoice. */
export interface BillingPeriod {
  start_date: IsoDate;
  end_date: IsoDate;
}

/** Classification of a client-visible invoice line. */
export type InvoiceLineKind =
  | "labor"
  | "expense"
  | "fixed_fee"
  | "overage_adjustment";

/** Single client-visible invoice line with 2-decimal-place printed amount. */
export interface InvoiceLine {
  source_id: string | null;
  kind: InvoiceLineKind;
  description: string;
  quantity: number;
  rate: number;
  amount: number;
  taxable: boolean;
}

/** Lifecycle status of an invoice record. */
export type InvoiceStatus = "draft" | "posted" | "voided";

/** Invoice record stored in the workspace (draft, posted, or voided). */
export interface Invoice {
  id: string;
  client_id: string;
  project_id: string;
  invoice_date: IsoDate;
  /** Present on generated drafts so live recalculation reuses the original range. */
  billing_period?: BillingPeriod;
  currency?: string;
  status: InvoiceStatus;
  lines: InvoiceLine[];
  subtotal: number;
  tax: number;
  total: number;
  retainer_applied: number;
  amount_due: number;
  payments: unknown[];
}

/** Compact summary of a saved `draft` invoice returned by `listDrafts`. */
export interface DraftInvoiceSummary {
  id: string;
  project_id: string;
  client_id: string;
  invoice_date: IsoDate;
  billing_period: BillingPeriod;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  retainer_applied: number;
  amount_due: number;
  line_count: number;
}

/** Single debit or credit line inside a double-entry general ledger journal entry. */
export interface JournalLine {
  /** Chart-of-accounts number (e.g., `"1200"`, `"2100"`, `"2200"`, `"2300"`, `"4000"`, `"4100"`, `"4900"`). */
  account: string;
  /** Non-negative 2-decimal-place debit amount; mutually exclusive with positive `credit`. */
  debit: number;
  /** Non-negative 2-decimal-place credit amount; mutually exclusive with positive `debit`. */
  credit: number;
}

/** Balanced double-entry general ledger journal entry produced when posting an invoice. */
export interface JournalEntry {
  /** Unique deterministic journal entry ID (e.g., `"JE-1042-1"`, `"JE-1042-2"`). */
  id: string;
  /** ISO posting date (`YYYY-MM-DD`) belonging to an open accounting period. */
  date: IsoDate;
  /** Originating invoice ID (e.g., `"INV-1042"`). */
  source: string;
  /** Human-readable accounting memo. */
  memo: string;
  /** Balanced debit and credit lines (`sum(debit) === sum(credit)` in exact cents). */
  lines: JournalLine[];
}

/**
 * Root JSON workspace container loaded into the in-memory store.
 * Accepts fixture-native singular `client` and/or multi-client `clients[]`.
 */
export interface WorkspaceData {
  meta: WorkspaceMeta;
  accounting_periods?: AccountingPeriod[];
  chart_of_accounts?: Account[];
  tax: TaxConfig;
  client?: Client;
  clients?: Client[];
  employees: Employee[];
  projects: Project[];
  time_entries: TimeEntry[];
  expenses: Expense[];
  invoices?: Invoice[];
  journal_entries?: JournalEntry[];
  rules?: string[];
}

/** Request DTO for generating or replacing a project's draft invoice. */
export interface DraftInvoiceRequest {
  project_id: string;
  start_date: IsoDate;
  end_date: IsoDate;
  invoice_date?: IsoDate;
}

/** Successful draft creation result. */
export interface DraftCreatedOutcome {
  outcome: "drafted";
  replaced_draft_id: string | null;
  invoice: Invoice;
}

/** Non-error outcome when nothing is billable in the requested billing period. */
export interface NoBillableItemsOutcome {
  outcome: "no_billable_items";
  project_id: string;
  billing_period: BillingPeriod;
  message: string;
}

/** Discriminated response payload for `draftInvoice`. */
export type DraftInvoiceOutcome = DraftCreatedOutcome | NoBillableItemsOutcome;

/** Request DTO for listing currently saved draft invoices. */
export interface ListDraftsRequest {
  project_id?: string;
}

/** Response payload for `listDrafts`. */
export interface ListDraftsResponse {
  drafts: DraftInvoiceSummary[];
}

/** Request DTO for reviewing a single saved draft invoice in full. */
export interface GetDraftRequest {
  invoice_id: string;
}

/** Response payload for `getDraft`. */
export interface GetDraftResponse {
  invoice: Invoice;
}

/** Request DTO for posting a saved `draft` invoice into an open accounting period. */
export interface PostInvoiceRequest {
  /** ID of an existing `draft` invoice (e.g., `"INV-1042"`). */
  invoice_id: string;
  /** Optional ISO posting date (`YYYY-MM-DD`); defaults to `draft.invoice_date`. */
  posting_date?: IsoDate;
}

/** Response payload for `postInvoice`. */
export interface PostInvoiceResponse {
  /** Finalized, frozen invoice transitioned to `status: "posted"`. */
  invoice: Invoice;
  /** Newly generated balanced journal entries (`0`, `1`, or `2` entries). */
  journal_entries: JournalEntry[];
}

/** Request DTO for retrieving any invoice (`draft`, `posted`, or `voided`) by ID. */
export interface GetInvoiceRequest {
  invoice_id: string;
}

/** Response payload for `getInvoice`. */
export interface GetInvoiceResponse {
  invoice: Invoice;
}

/** Request DTO for listing ledger journal entries (all or filtered by `source`). */
export interface ListJournalEntriesRequest {
  source?: string;
}

/** Response payload for `listJournalEntries`. */
export interface ListJournalEntriesResponse {
  journal_entries: JournalEntry[];
}

/** Hourly project balance update committed atomically when posting an hourly invoice. */
export interface HourlyProjectPostUpdate {
  projectId: string;
  newLaborBilledToDate: number;
  historyEntry?: BilledHistoryEntry;
}

/** Fixed-fee project progress update committed atomically when posting a fixed-fee line. */
export interface FixedFeeProjectPostUpdate {
  projectId: string;
  newPercentCompleteBilled: number;
  newBilledToDate: number;
}

/** Atomic commit payload passed to `InvoicingStore.commitPostedInvoice`. */
export interface PostInvoiceCommitPayload {
  postedInvoice: Invoice;
  journalEntries: JournalEntry[];
  billedTimeEntryIds: string[];
  billedExpenseIds: string[];
  clientId: string;
  newClientRetainerBalance: number;
  hourlyProjectUpdate?: HourlyProjectPostUpdate;
  fixedFeeProjectUpdate?: FixedFeeProjectPostUpdate;
}

/** Command item accepted by the CLI batch `run` command. */
export type CliBatchCommand =
  | { command: "draft"; payload: DraftInvoiceRequest }
  | { command: "list-drafts"; payload?: ListDraftsRequest }
  | { command: "get-draft"; payload: GetDraftRequest }
  | { command: "post"; payload: PostInvoiceRequest }
  | { command: "get-invoice"; payload: GetInvoiceRequest }
  | { command: "list-journals"; payload?: ListJournalEntriesRequest };
