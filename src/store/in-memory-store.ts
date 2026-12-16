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
import type { InvoicingStore, SaveDraftResult } from "./invoicing-store.js";

const INVOICE_ID_PATTERN = /^INV-(\d+)$/;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPercentageInRange(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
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

  const seenClientIds = new Set<string>();
  const clients: Client[] = [];
  for (const client of rawClients) {
    if (!client || typeof client.id !== "string" || client.id.trim().length === 0) {
      return err("INVALID_WORKSPACE_DATA", "Every client must have a non-empty string id.");
    }
    if (
      client.retainer_balance !== undefined &&
      !isNonNegativeFinite(client.retainer_balance)
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Client ${client.id} has invalid retainer_balance: ${String(client.retainer_balance)}.`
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
    if (!seenClientIds.has(client.id)) {
      seenClientIds.add(client.id);
      clients.push(client);
    }
  }

  if (!Array.isArray(data.employees)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace employees must be an array.");
  }
  for (const emp of data.employees) {
    if (!emp || typeof emp.id !== "string" || !isNonNegativeFinite(emp.bill_rate)) {
      return err("INVALID_WORKSPACE_DATA", `Invalid employee record: ${JSON.stringify(emp)}`);
    }
  }

  if (!Array.isArray(data.projects)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace projects must be an array.");
  }
  for (const project of data.projects) {
    if (!project || typeof project.id !== "string" || typeof project.client_id !== "string") {
      return err("INVALID_WORKSPACE_DATA", `Invalid project record: ${JSON.stringify(project)}`);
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
        typeof project.billed_to_date !== "number" ||
        !Number.isFinite(project.billed_to_date)
      ) {
        return err(
          "INVALID_WORKSPACE_DATA",
          `Fixed-fee project ${project.id} has invalid fee or percent_complete fields.`
        );
      }
    } else {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Project ${String((project as { id?: unknown }).id)} has unsupported contract_type.`
      );
    }
  }

  if (!Array.isArray(data.time_entries)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace time_entries must be an array.");
  }
  for (const te of data.time_entries) {
    if (
      !te ||
      typeof te.id !== "string" ||
      !isValidIsoDate(te.date) ||
      !isNonNegativeFinite(te.hours) ||
      (te.status !== "unbilled" && te.status !== "billed") ||
      (te.write_down_pct !== undefined && !isPercentageInRange(te.write_down_pct))
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invalid time entry ${String(te?.id)}: check date, hours, status, and write_down_pct.`
      );
    }
  }

  if (!Array.isArray(data.expenses)) {
    return err("INVALID_WORKSPACE_DATA", "Workspace expenses must be an array.");
  }
  for (const ex of data.expenses) {
    if (
      !ex ||
      typeof ex.id !== "string" ||
      !isValidIsoDate(ex.date) ||
      !isNonNegativeFinite(ex.cost) ||
      (ex.status !== "unbilled" && ex.status !== "billed") ||
      (ex.markup_pct !== undefined && !isNonNegativeFinite(ex.markup_pct)) ||
      (ex.write_down_pct !== undefined && !isPercentageInRange(ex.write_down_pct))
    ) {
      return err(
        "INVALID_WORKSPACE_DATA",
        `Invalid expense ${String(ex?.id)}: check date, cost, status, markup_pct, and write_down_pct.`
      );
    }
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
  private nextInvoiceSeq: number;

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

    let maxSeq = 1000;
    for (const inv of this.invoices) {
      const match = INVOICE_ID_PATTERN.exec(inv.id);
      if (match) {
        const num = Number.parseInt(match[1]!, 10);
        if (num > maxSeq) {
          maxSeq = num;
        }
      }
    }
    this.nextInvoiceSeq = maxSeq + 1;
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
    const id = `INV-${this.nextInvoiceSeq}`;
    this.nextInvoiceSeq += 1;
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
    return { replacedDraftId };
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
