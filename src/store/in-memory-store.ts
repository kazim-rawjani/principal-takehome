/**
 * Concrete in-memory implementation of `InvoicingStore`.
 *
 * Strictly obeys Constitution Principle I: all state resides in memory, no
 * database or disk persistence is used, and restarting resets all state.
 * Defensive cloning protects internal state from external caller mutation.
 */

import { err, ok, type ServiceResult } from "../domain/errors.js";
import type {
  Client,
  Employee,
  Expense,
  Invoice,
  Project,
  TaxConfig,
  TimeEntry,
  WorkspaceData,
  WorkspaceMeta
} from "../domain/types.js";
import { isValidIsoDate } from "../lib/dates.js";
import { amountToCents, roundPercentOfAmount } from "../lib/money.js";
import type { InvoicingStore, SaveDraftResult } from "./invoicing-store.js";

const INVOICE_ID_PATTERN = /^INV-(\d+)$/;
/** Digit cap so sequence parsing stays exact without allocating unbounded BigInts. */
const MAX_INVOICE_SEQ_DIGITS = 40;
const INVOICE_LINE_KINDS = new Set([
  "labor",
  "expense",
  "fixed_fee",
  "overage_adjustment"
]);

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPercentageInRange(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clientBillingKey(client: Client): string {
  return [
    client.name,
    String(client.retainer_balance ?? 0),
    String(client.retainer_auto_apply ?? false)
  ].join("\0");
}

function validateInvoices(invoices: unknown): ServiceResult<void> {
  if (invoices === undefined) {
    return ok(undefined);
  }
  if (!Array.isArray(invoices)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace invoices must be an array when provided.");
  }

  const seenIds = new Set<string>();
  for (let index = 0; index < invoices.length; index += 1) {
    const invoice = invoices[index] as Invoice | null;
    if (!invoice || typeof invoice !== "object") {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invoice at index ${index} must be an object.`
      );
    }
    if (!isNonEmptyString(invoice.id) || !INVOICE_ID_PATTERN.test(invoice.id)) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invoice at index ${index} must have an id of the form INV-<digits>.`
      );
    }
    const digits = INVOICE_ID_PATTERN.exec(invoice.id)![1]!;
    if (digits.length > MAX_INVOICE_SEQ_DIGITS) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invoice ${invoice.id} exceeds the ${MAX_INVOICE_SEQ_DIGITS}-digit sequence limit.`
      );
    }
    if (seenIds.has(invoice.id)) {
      return err("INVALID_WORKSPACE_DATA", `Duplicate invoice id ${invoice.id}.`);
    }
    seenIds.add(invoice.id);

    if (invoice.status !== "draft" && invoice.status !== "posted" && invoice.status !== "voided") {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} has an invalid status.`);
    }
    if (!isNonEmptyString(invoice.client_id) || !isNonEmptyString(invoice.project_id)) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invoice ${invoice.id} is missing client_id or project_id.`
      );
    }
    if (!isValidIsoDate(invoice.invoice_date)) {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} has an invalid invoice_date.`);
    }
    if (invoice.currency !== undefined && typeof invoice.currency !== "string") {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} has an invalid currency.`);
    }

    const period = invoice.billing_period;
    if (invoice.status === "draft") {
      if (
        !period ||
        !isValidIsoDate(period.start_date) ||
        !isValidIsoDate(period.end_date) ||
        period.start_date > period.end_date
      ) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Draft invoice ${invoice.id} requires a valid billing_period.`
        );
      }
    } else if (
      period !== undefined &&
      (!isValidIsoDate(period.start_date) ||
        !isValidIsoDate(period.end_date) ||
        period.start_date > period.end_date)
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invoice ${invoice.id} has an invalid billing_period.`
      );
    }

    if (!Array.isArray(invoice.lines)) {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} is missing a lines array.`);
    }
    for (let lineIndex = 0; lineIndex < invoice.lines.length; lineIndex += 1) {
      const line = invoice.lines[lineIndex];
      if (!line || typeof line !== "object") {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Invoice ${invoice.id} line ${lineIndex} must be an object.`
        );
      }
      if (!(line.source_id === null || typeof line.source_id === "string")) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Invoice ${invoice.id} line ${lineIndex} has an invalid source_id.`
        );
      }
      if (typeof line.kind !== "string" || !INVOICE_LINE_KINDS.has(line.kind)) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Invoice ${invoice.id} line ${lineIndex} has an invalid kind.`
        );
      }
      if (
        typeof line.description !== "string" ||
        !isFiniteNumber(line.quantity) ||
        !isFiniteNumber(line.rate) ||
        !isFiniteNumber(line.amount) ||
        typeof line.taxable !== "boolean"
      ) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Invoice ${invoice.id} line ${lineIndex} has invalid description, quantity, rate, amount, or taxable.`
        );
      }
    }

    if (
      !isFiniteNumber(invoice.subtotal) ||
      !isFiniteNumber(invoice.tax) ||
      !isFiniteNumber(invoice.total) ||
      !isFiniteNumber(invoice.retainer_applied) ||
      !isFiniteNumber(invoice.amount_due)
    ) {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} has invalid money totals.`);
    }
    if (!Array.isArray(invoice.payments)) {
      return err("INVALID_WORKSPACE_DATA", `Invoice ${invoice.id} payments must be an array.`);
    }
  }

  return ok(undefined);
}

function validateWorkspace(data: WorkspaceData): ServiceResult<Client[]> {
  if (!data || typeof data !== "object") {
    return err("INVALID_WORKSPACE_DATA", "Workspace data must be a JSON object.");
  }

  if (!data.meta || !isValidIsoDate(data.meta.today)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace meta.today must be a valid YYYY-MM-DD date.");
  }

  if (typeof data.meta.currency !== "string" || data.meta.currency.trim().length === 0) {
    return err("INVALID_WORKSPACE_DATA", "Workspace meta.currency must be a non-empty string.");
  }

  if (
    !data.tax ||
    !isNonNegativeFinite(data.tax.rate_pct) ||
    !Array.isArray(data.tax.applies_to) ||
    !data.tax.applies_to.every((cat) => cat === "labor" || cat === "expense")
  ) {
    return err(
      "INVALID_WORKSPACE_DATA",
      "Workspace tax must include non-negative rate_pct and applies_to entries of 'labor' or 'expense'."
    );
  }

  const rawClients: Client[] = [];
  if (data.client !== undefined) {
    rawClients.push(data.client);
  }
  if (Array.isArray(data.clients)) {
    rawClients.push(...data.clients);
  }
  if (rawClients.length === 0) {
    return err(
      "INVALID_WORKSPACE_DATA",
      "Workspace must include at least one client via `client` or `clients`."
    );
  }

  const seenClientKeys = new Map<string, string>();
  const clients: Client[] = [];
  for (const client of rawClients) {
    if (!client || !isNonEmptyString(client.id)) {
      return err("INVALID_WORKSPACE_DATA", "Every client must have a non-empty string id.");
    }
    if (typeof client.name !== "string") {
      return err("INVALID_WORKSPACE_DATA", `Client ${client.id} is missing a string name.`);
    }
    if (
      client.retainer_balance !== undefined &&
      !isNonNegativeFinite(client.retainer_balance)
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Client ${client.id} has an invalid retainer_balance.`
      );
    }
    if (
      client.retainer_auto_apply !== undefined &&
      typeof client.retainer_auto_apply !== "boolean"
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Client ${client.id} has non-boolean retainer_auto_apply.`
      );
    }
    const billingKey = clientBillingKey(client);
    const previous = seenClientKeys.get(client.id);
    if (previous === undefined) {
      seenClientKeys.set(client.id, billingKey);
      clients.push(client);
    } else if (previous !== billingKey) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Client ${client.id} is defined more than once with conflicting name, retainer_balance, or retainer_auto_apply.`
      );
    }
  }

  if (!Array.isArray(data.employees)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace employees must be an array.");
  }
  const seenEmployeeIds = new Set<string>();
  for (const emp of data.employees) {
    if (!emp || !isNonEmptyString(emp.id) || typeof emp.name !== "string" || !isNonNegativeFinite(emp.bill_rate)) {
      const id = emp && isNonEmptyString(emp.id) ? emp.id : null;
      return err(
        "INVALID_WORKSPACE_DATA",
        id
          ? `Employee ${id} has an invalid name or bill_rate.`
          : "An employee record is missing a non-empty string id or has an invalid name or bill_rate."
      );
    }
    if (seenEmployeeIds.has(emp.id)) {
      return err("INVALID_WORKSPACE_DATA", `Duplicate employee id ${emp.id}.`);
    }
    seenEmployeeIds.add(emp.id);
  }

  if (!Array.isArray(data.projects)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace projects must be an array.");
  }
  const seenProjectIds = new Set<string>();
  for (const project of data.projects) {
    if (!project || !isNonEmptyString(project.id) || !isNonEmptyString(project.client_id)) {
      return err(
        "INVALID_WORKSPACE_DATA",
        "A project record is missing a non-empty string id or client_id."
      );
    }
    if (seenProjectIds.has(project.id)) {
      return err("INVALID_WORKSPACE_DATA", `Duplicate project id ${project.id}.`);
    }
    seenProjectIds.add(project.id);
    if (typeof project.name !== "string") {
      return err("INVALID_WORKSPACE_DATA", `Project ${project.id} is missing a string name.`);
    }
    if (project.contract_type === "hourly") {
      if (!isNonNegativeFinite(project.labor_billed_to_date)) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Hourly project ${project.id} has invalid labor_billed_to_date.`
        );
      }
      if (
        project.bill_max !== undefined &&
        (!isNonNegativeFinite(project.bill_max.amount) ||
          project.bill_max.applies_to !== "labor")
      ) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Hourly project ${project.id} has invalid bill_max (expected non-negative amount and applies_to: "labor").`
        );
      }
    } else if (project.contract_type === "fixed_fee") {
      if (
        !isNonNegativeFinite(project.fee) ||
        !isPercentageInRange(project.percent_complete_billed) ||
        !isPercentageInRange(project.percent_complete_current) ||
        !isNonNegativeFinite(project.billed_to_date)
      ) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Fixed-fee project ${project.id} has invalid fee, percent_complete, or billed_to_date.`
        );
      }
      const expectedBilled = roundPercentOfAmount(
        project.fee,
        project.percent_complete_billed
      );
      if (amountToCents(project.billed_to_date) !== expectedBilled) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Fixed-fee project ${project.id} billed_to_date does not match fee × percent_complete_billed.`
        );
      }
    } else {
      const projectId = (project as { id?: unknown }).id;
      return err(
        "INVALID_WORKSPACE_DATA",
        isNonEmptyString(projectId)
          ? `Project ${projectId} has an unsupported contract_type.`
          : "A project record has an unsupported contract_type."
      );
    }
  }

  if (!Array.isArray(data.time_entries)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace time_entries must be an array.");
  }
  const seenTimeEntryIds = new Set<string>();
  for (const te of data.time_entries) {
    const entryId = te && isNonEmptyString(te.id) ? te.id : "(missing id)";
    if (
      !te ||
      !isNonEmptyString(te.id) ||
      !isNonEmptyString(te.project_id) ||
      !isNonEmptyString(te.employee_id) ||
      typeof te.description !== "string" ||
      !isValidIsoDate(te.date) ||
      !isNonNegativeFinite(te.hours) ||
      (te.status !== "unbilled" && te.status !== "billed") ||
      (te.write_down_pct !== undefined && !isPercentageInRange(te.write_down_pct)) ||
      (te.invoice_id !== undefined && typeof te.invoice_id !== "string")
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invalid time entry ${entryId}: check id, project_id, employee_id, date, hours, description, status, and write_down_pct.`
      );
    }
    if (seenTimeEntryIds.has(te.id)) {
      return err("INVALID_WORKSPACE_DATA", `Duplicate time entry id ${te.id}.`);
    }
    seenTimeEntryIds.add(te.id);
  }

  if (!Array.isArray(data.expenses)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace expenses must be an array.");
  }
  const seenExpenseIds = new Set<string>();
  for (const ex of data.expenses) {
    const expenseId = ex && isNonEmptyString(ex.id) ? ex.id : "(missing id)";
    if (
      !ex ||
      !isNonEmptyString(ex.id) ||
      !isNonEmptyString(ex.project_id) ||
      typeof ex.category !== "string" ||
      ex.category.trim().length === 0 ||
      !isValidIsoDate(ex.date) ||
      !isNonNegativeFinite(ex.cost) ||
      (ex.status !== "unbilled" && ex.status !== "billed") ||
      (ex.markup_pct !== undefined && !isNonNegativeFinite(ex.markup_pct)) ||
      (ex.write_down_pct !== undefined && !isPercentageInRange(ex.write_down_pct)) ||
      (ex.invoice_id !== undefined && typeof ex.invoice_id !== "string")
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invalid expense ${expenseId}: check id, project_id, date, category, cost, status, markup_pct, and write_down_pct.`
      );
    }
    if (seenExpenseIds.has(ex.id)) {
      return err("INVALID_WORKSPACE_DATA", `Duplicate expense id ${ex.id}.`);
    }
    seenExpenseIds.add(ex.id);
  }

  const invoiceValidation = validateInvoices(data.invoices);
  if (!invoiceValidation.ok) {
    return invoiceValidation;
  }

  return ok(clients);
}

/**
 * In-memory datastore seeded from JSON (`WorkspaceData`).
 * All read methods return cloned objects so callers cannot mutate store state.
 */
export class InMemoryInvoicingStore implements InvoicingStore {
  private readonly meta: WorkspaceMeta;
  private readonly tax: TaxConfig;
  private readonly clients: Map<string, Client>;
  private readonly employees: Map<string, Employee>;
  private readonly projects: Map<string, Project>;
  private readonly timeEntries: TimeEntry[];
  private readonly expenses: Expense[];
  private readonly invoices: Invoice[];
  private readonly usedInvoiceIds: Set<string>;
  private nextInvoiceSeq: bigint;

  private constructor(data: WorkspaceData, normalizedClients: Client[]) {
    this.meta = clone(data.meta);
    this.tax = clone(data.tax);

    this.clients = new Map(
      normalizedClients.map((c) => [
        c.id,
        { ...clone(c), retainer_balance: c.retainer_balance ?? 0 }
      ])
    );
    this.employees = new Map(data.employees.map((e) => [e.id, clone(e)]));
    this.projects = new Map(data.projects.map((p) => [p.id, clone(p)]));
    this.timeEntries = clone(data.time_entries);
    this.expenses = clone(data.expenses);
    this.invoices = clone(data.invoices ?? []);
    this.usedInvoiceIds = new Set(this.invoices.map((inv) => inv.id));

    let maxSeq = 1000n;
    for (const inv of this.invoices) {
      const match = INVOICE_ID_PATTERN.exec(inv.id);
      if (!match || match[1]!.length > MAX_INVOICE_SEQ_DIGITS) {
        continue;
      }
      const num = BigInt(match[1]!);
      if (num > maxSeq) {
        maxSeq = num;
      }
    }
    this.nextInvoiceSeq = maxSeq + 1n;
  }

  /**
   * Validates and loads a `WorkspaceData` JSON payload into a new in-memory store.
   *
   * @param data - Parsed workspace JSON (such as `fixture.json`).
   * @returns `ServiceResult` wrapping the initialized store or an `INVALID_WORKSPACE_DATA` error.
   */
  public static fromWorkspaceData(
    data: WorkspaceData
  ): ServiceResult<InMemoryInvoicingStore> {
    const validation = validateWorkspace(data);
    if (!validation.ok) {
      return validation;
    }
    return ok(new InMemoryInvoicingStore(data, validation.data));
  }

  /** @inheritdoc */
  public getMeta(): WorkspaceMeta {
    return clone(this.meta);
  }

  /** @inheritdoc */
  public getTaxConfig(): TaxConfig {
    return clone(this.tax);
  }

  /** @inheritdoc */
  public getClientById(clientId: string): Client | undefined {
    const client = this.clients.get(clientId);
    return client ? clone(client) : undefined;
  }

  /** @inheritdoc */
  public getProjectById(projectId: string): Project | undefined {
    const project = this.projects.get(projectId);
    return project ? clone(project) : undefined;
  }

  /** @inheritdoc */
  public getEmployeeById(employeeId: string): Employee | undefined {
    const employee = this.employees.get(employeeId);
    return employee ? clone(employee) : undefined;
  }

  /** @inheritdoc */
  public getTimeEntriesByProject(projectId: string): TimeEntry[] {
    return this.timeEntries
      .filter((entry) => entry.project_id === projectId)
      .map((entry) => clone(entry));
  }

  /** @inheritdoc */
  public getExpensesByProject(projectId: string): Expense[] {
    return this.expenses
      .filter((expense) => expense.project_id === projectId)
      .map((expense) => clone(expense));
  }

  /** @inheritdoc */
  public allocateNextInvoiceId(): string {
    let id = `INV-${this.nextInvoiceSeq.toString()}`;
    while (this.usedInvoiceIds.has(id)) {
      this.nextInvoiceSeq += 1n;
      id = `INV-${this.nextInvoiceSeq.toString()}`;
    }
    this.usedInvoiceIds.add(id);
    this.nextInvoiceSeq += 1n;
    return id;
  }

  /** @inheritdoc */
  public saveOrReplaceProjectDraft(draft: Invoice): SaveDraftResult {
    const existingIndex = this.invoices.findIndex(
      (inv) => inv.status === "draft" && inv.project_id === draft.project_id
    );
    let replacedDraftId: string | null = null;
    if (existingIndex !== -1) {
      replacedDraftId = this.invoices[existingIndex]!.id;
      this.invoices.splice(existingIndex, 1);
    }
    this.invoices.push(clone(draft));
    this.noteInvoiceId(draft.id);
    return { replacedDraftId };
  }

  private noteInvoiceId(invoiceId: string): void {
    this.usedInvoiceIds.add(invoiceId);
    const match = INVOICE_ID_PATTERN.exec(invoiceId);
    if (!match || match[1]!.length > MAX_INVOICE_SEQ_DIGITS) {
      return;
    }
    const num = BigInt(match[1]!);
    if (num >= this.nextInvoiceSeq) {
      this.nextInvoiceSeq = num + 1n;
    }
  }

  /** @inheritdoc */
  public listDraftInvoices(projectId?: string): Invoice[] {
    return this.invoices
      .filter(
        (inv) =>
          inv.status === "draft" &&
          (projectId === undefined || inv.project_id === projectId)
      )
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((inv) => clone(inv));
  }

  /** @inheritdoc */
  public getInvoiceById(invoiceId: string): Invoice | undefined {
    const invoice = this.invoices.find((inv) => inv.id === invoiceId);
    return invoice ? clone(invoice) : undefined;
  }

  /**
   * Returns a cloned snapshot of all invoices, time entries, expenses, projects,
   * and clients for state inspection and non-mutation verification.
   */
  public getStateSnapshot(): {
    clients: Client[];
    projects: Project[];
    time_entries: TimeEntry[];
    expenses: Expense[];
    invoices: Invoice[];
  } {
    return {
      clients: Array.from(this.clients.values()).map((c) => clone(c)),
      projects: Array.from(this.projects.values()).map((p) => clone(p)),
      time_entries: clone(this.timeEntries),
      expenses: clone(this.expenses),
      invoices: clone(this.invoices)
    };
  }

  /**
   * Updates a client's retainer balance in memory (used by downstream posting/void
   * features and live-recalculation tests).
   *
   * @param clientId - Target client ID.
   * @param newBalance - Updated non-negative retainer balance.
   * @returns `true` if updated, `false` if client not found or balance invalid.
   */
  public setClientRetainerBalance(clientId: string, newBalance: number): boolean {
    const client = this.clients.get(clientId);
    if (!client || !isNonNegativeFinite(newBalance)) {
      return false;
    }
    client.retainer_balance = newBalance;
    return true;
  }

  /**
   * Marks specified time entries and expenses as `billed` (simulates another
   * invoice posting for live draft recalculation verification).
   *
   * @param entryIds - Time entry or expense IDs to mark billed.
   * @param invoiceId - Posted invoice ID to attach.
   */
  public markEntriesBilled(entryIds: readonly string[], invoiceId: string): void {
    const idSet = new Set(entryIds);
    for (const te of this.timeEntries) {
      if (idSet.has(te.id)) {
        te.status = "billed";
        te.invoice_id = invoiceId;
      }
    }
    for (const ex of this.expenses) {
      if (idSet.has(ex.id)) {
        ex.status = "billed";
        ex.invoice_id = invoiceId;
      }
    }
  }
}
