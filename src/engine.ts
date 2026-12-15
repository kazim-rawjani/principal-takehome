import { fromCents, percentCents, productCents, sumCents, toCents } from "./money.ts"
import type {
  Account,
  AccountingPeriod,
  BillingDocument,
  Client,
  ClientDataInput,
  CreditMemo,
  DocumentLine,
  Employee,
  EngineConfig,
  Expense,
  Fixture,
  Invoice,
  JournalEntry,
  Payment,
  Project,
  Tax,
  TimeEntry,
} from "./types.ts"

const DATE = /^\d{4}-\d{2}-\d{2}$/

export class InvoicingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvoicingError"
  }
}

interface UsageRow {
  date: string
  id: string
  kind: "time" | "expense"
}

/**
 * In-memory invoicing engine.
 * Drafts do not change state. Posting, payments, void, and period close do.
 * Posting always recalculates from current unbilled usage.
 */
export class InvoicingEngine {
  private readonly defaultCurrency: string
  private readonly periodCloseDay: number
  private clients: Client[] = []
  private employees: Employee[] = []
  private projects: Project[] = []
  private timeEntries: TimeEntry[] = []
  private expenses: Expense[] = []
  private invoices: Invoice[] = []
  private credits: CreditMemo[] = []
  private journals: JournalEntry[] = []
  private periods: AccountingPeriod[] = []
  private accounts: Account[] = []
  private tax: Tax = { rate_pct: 0, applies_to: [] }
  private today = ""

  constructor(config: EngineConfig = {}) {
    this.defaultCurrency = config.currency ?? "USD"
    this.periodCloseDay = config.periodCloseDay ?? 1
    if (this.periodCloseDay < 1 || this.periodCloseDay > 28) {
      throw new InvoicingError("Period close day must be from 1 through 28")
    }
  }

  restart(): void {
    this.clients = []
    this.employees = []
    this.projects = []
    this.timeEntries = []
    this.expenses = []
    this.invoices = []
    this.credits = []
    this.journals = []
    this.periods = []
    this.accounts = []
    this.tax = { rate_pct: 0, applies_to: [] }
    this.today = ""
  }

  loadFixture(fixture: Fixture): void {
    if (!this.isEmpty()) {
      throw new InvoicingError("Engine already has state. Restart before loading a fixture.")
    }
    const client = structuredClone(fixture.client)
    if (client.currency !== undefined && client.currency !== fixture.meta.currency) {
      throw new InvoicingError(
        `No conversion from ${fixture.meta.currency} to ${client.currency}`,
      )
    }
    client.currency = fixture.meta.currency
    this.today = fixture.meta.today
    this.clients = [client]
    this.employees = structuredClone(fixture.employees)
    this.projects = structuredClone(fixture.projects)
    this.timeEntries = structuredClone(fixture.time_entries)
    this.expenses = structuredClone(fixture.expenses)
    this.periods = structuredClone(fixture.accounting_periods)
    this.accounts = structuredClone(fixture.chart_of_accounts)
    this.tax = structuredClone(fixture.tax)
    this.journals = structuredClone(fixture.journal_entries)
    this.invoices = fixture.invoices.map((invoice) => ({
      document_type: "invoice" as const,
      id: invoice.id,
      client_id: invoice.client_id,
      project_id: invoice.project_id,
      invoice_date: invoice.invoice_date,
      status: invoice.status as Invoice["status"],
      lines: structuredClone(invoice.lines),
      subtotal: invoice.subtotal,
      tax: invoice.tax,
      total: invoice.total,
      retainer_applied: invoice.retainer_applied,
      amount_due: invoice.amount_due,
      payments: structuredClone(invoice.payments ?? []),
    }))
    for (const invoice of this.invoices) this.assertPrinted(invoice)
    for (const journal of this.journals) this.assertJournal(journal)
  }

  acceptClientData(input: ClientDataInput): void {
    if (input.client) this.acceptClient(input.client, input.currency)
    this.assertPayloadCurrency(input)
    if (input.tax) this.tax = structuredClone(input.tax)
    for (const account of input.chart_of_accounts ?? []) this.addAccount(account)
    for (const period of input.accounting_periods ?? []) this.addPeriod(period)
    for (const employee of input.employees ?? []) this.addEmployee(employee)
    for (const project of input.projects ?? []) this.addProject(project)
    for (const entry of input.time_entries ?? []) this.addTimeEntry(entry)
    for (const expense of input.expenses ?? []) this.addExpense(expense)
  }

  addClient(client: Client): void {
    this.rejectDuplicate(this.clients, client.id, "client")
    const stored = structuredClone(client)
    stored.currency = stored.currency ?? this.defaultCurrency
    this.clients.push(stored)
  }

  private acceptClient(client: Client, payloadCurrency: string | undefined): void {
    const existing = this.clients.find((item) => item.id === client.id)
    const incoming = payloadCurrency ?? client.currency
    if (existing) {
      if (incoming !== undefined && existing.currency !== undefined && incoming !== existing.currency) {
        throw new InvoicingError(`No conversion from ${incoming} to ${existing.currency}`)
      }
      return
    }
    if (
      payloadCurrency !== undefined &&
      client.currency !== undefined &&
      payloadCurrency !== client.currency
    ) {
      throw new InvoicingError(`No conversion from ${payloadCurrency} to ${client.currency}`)
    }
    this.addClient({ ...client, currency: incoming ?? this.defaultCurrency })
  }

  private assertPayloadCurrency(input: ClientDataInput): void {
    if (input.currency === undefined) return
    const clientIds = new Set<string>()
    for (const project of input.projects ?? []) clientIds.add(project.client_id)
    for (const entry of [...(input.time_entries ?? []), ...(input.expenses ?? [])]) {
      const project =
        this.projects.find((item) => item.id === entry.project_id) ??
        input.projects?.find((item) => item.id === entry.project_id)
      if (project) clientIds.add(project.client_id)
    }
    const targets = clientIds.size > 0 ? [...clientIds] : this.clients.map((client) => client.id)
    for (const id of targets) {
      const client = this.clients.find((item) => item.id === id)
      if (client?.currency !== undefined && client.currency !== input.currency) {
        throw new InvoicingError(`No conversion from ${input.currency} to ${client.currency}`)
      }
    }
  }

  addEmployee(employee: Employee): void {
    this.rejectDuplicate(this.employees, employee.id, "employee")
    this.employees.push(structuredClone(employee))
  }

  addAccount(account: Account): void {
    this.rejectDuplicate(this.accounts, account.number, "account")
    this.accounts.push(structuredClone(account))
  }

  addPeriod(period: AccountingPeriod): void {
    if (this.periods.some((item) => item.period === period.period)) {
      throw new InvoicingError(`Period ${period.period} already exists and cannot be corrected`)
    }
    this.periods.push(structuredClone(period))
  }

  addProject(project: Project): void {
    this.rejectDuplicate(this.projects, project.id, "project")
    this.requireClient(project.client_id)
    if (project.contract_type !== "hourly" && project.contract_type !== "fixed_fee") {
      throw new InvoicingError(`Unsupported contract type on ${project.id}`)
    }
    this.projects.push(structuredClone(project))
  }

  addTimeEntry(entry: TimeEntry): void {
    this.rejectDuplicate(this.timeEntries, entry.id, "time entry")
    this.requireProject(entry.project_id)
    this.requireEmployee(entry.employee_id)
    this.assertDate(entry.date)
    this.timeEntries.push(structuredClone(entry))
  }

  addExpense(expense: Expense): void {
    this.rejectDuplicate(this.expenses, expense.id, "expense")
    this.requireProject(expense.project_id)
    this.assertDate(expense.date)
    this.expenses.push(structuredClone(expense))
  }

  /**
   * Preview one project for an inclusive date range. Does not post or consume usage.
   * `retainerAvailable` lets a multi-project preview apply one balance in project-id order.
   */
  draft(projectId: string, from: string, to: string, retainerAvailable?: number): BillingDocument {
    this.assertRange(from, to)
    const project = this.requireProject(projectId)
    if (project.contract_type === "hourly") {
      return this.draftHourly(project, from, to, retainerAvailable)
    }
    return this.draftFixedFee(project, from, to, retainerAvailable)
  }

  /** Preview every project. Retainer is applied in project-id order and is not saved. */
  draftRange(from: string, to: string): BillingDocument[] {
    this.assertRange(from, to)
    const remaining = new Map<string, number>()
    const documents: BillingDocument[] = []
    for (const project of this.projectsInOrder()) {
      const client = this.requireClient(project.client_id)
      if (!remaining.has(client.id)) remaining.set(client.id, client.retainer_balance)
      const document = this.draft(project.id, from, to, remaining.get(client.id))
      documents.push(document)
      if (document.document_type === "invoice") {
        const left = toCents(remaining.get(client.id) ?? 0) - toCents(document.retainer_applied)
        remaining.set(client.id, fromCents(left))
      }
    }
    return documents
  }

  /** Recalculate and commit the document for one project and range. */
  post(projectId: string, from: string, to: string): BillingDocument {
    const document = this.draft(projectId, from, to)
    if (document.document_type === "invoice") {
      if (document.lines.length === 0) throw new InvoicingError("Nothing to post")
      this.assertOpen(document.invoice_date)
      return this.commitInvoice(document)
    }
    this.assertOpen(document.credit_date)
    return this.commitCredit(document)
  }

  /**
   * For each project, post unbilled work from the start of the open period through `date`.
   * A later run bills only what is still unbilled, which is the day-change behavior.
   */
  /**
   * Post unbilled work through `date`. A period whose close day is on or before
   * `date` is billed through its end and then closed. The period that contains
   * `date` stays open and is billed only through `date`.
   */
  runUpTo(date: string): BillingDocument[] {
    this.assertDate(date)
    const current = this.periodFor(date)
    const posted: BillingDocument[] = []
    const ordered = this.periods.slice().sort((left, right) => (left.start < right.start ? -1 : 1))
    for (const period of ordered) {
      if (period.status !== "open" || date < this.closeOn(period)) continue
      const through = date < period.end ? date : period.end
      posted.push(...this.postProjects(period.start, through))
      period.status = "closed"
      this.openFollowingPeriod(period)
    }
    if (current.status !== "open") {
      throw new InvoicingError(`Cannot post into closed period ${current.period}`)
    }
    posted.push(...this.postProjects(current.start, date))
    return posted
  }

  private postProjects(from: string, to: string): BillingDocument[] {
    const posted: BillingDocument[] = []
    for (const project of this.projectsInOrder()) {
      const preview = this.draft(project.id, from, to)
      if (preview.document_type === "invoice" && preview.lines.length === 0) continue
      posted.push(this.post(project.id, from, to))
    }
    return posted
  }

  applyPayment(input: {
    invoiceId: string
    date: string
    amount: number
    merchantFee?: number
  }): { payment: Payment; journal: JournalEntry } {
    this.assertDate(input.date)
    this.assertOpen(input.date)
    const invoice = this.requireInvoice(input.invoiceId)
    if (invoice.status !== "posted") {
      throw new InvoicingError(`Invoice ${invoice.id} is ${invoice.status}`)
    }
    const amountCents = toCents(input.amount)
    const feeCents = toCents(input.merchantFee ?? 0)
    if (amountCents <= 0) throw new InvoicingError("Payment amount must be positive")
    if (feeCents < 0) throw new InvoicingError("Merchant fee cannot be negative")
    const paid = sumCents(invoice.payments.map((payment) => payment.amount))
    const open = toCents(invoice.amount_due) - paid
    if (amountCents > open) {
      throw new InvoicingError(`Payment exceeds the open balance of ${invoice.id}`)
    }
    const payment: Payment = {
      id: this.nextNumberedId("PAY-", this.invoices.flatMap((item) => item.payments).map((item) => item.id)),
      date: input.date,
      amount: fromCents(amountCents),
      ...(feeCents > 0 ? { merchant_fee: fromCents(feeCents) } : {}),
    }
    const lines = [
      { account: "1100", debit: payment.amount, credit: 0 },
      { account: "1200", debit: 0, credit: payment.amount },
    ]
    if (feeCents > 0) {
      lines.push({ account: "6100", debit: payment.merchant_fee ?? 0, credit: 0 })
      lines.push({ account: "1100", debit: 0, credit: payment.merchant_fee ?? 0 })
    }
    const journal: JournalEntry = {
      id: `JE-${payment.id}`,
      date: input.date,
      source: invoice.id ?? input.invoiceId,
      memo: `Payment ${payment.id} on ${invoice.id}`,
      lines,
    }
    this.assertJournal(journal)
    invoice.payments.push(payment)
    this.journals.push(journal)
    return { payment: structuredClone(payment), journal: structuredClone(journal) }
  }

  /**
   * Leave the original journals in place and post reversing entries on `voidDate`,
   * which must fall in an open period.
   */
  voidInvoice(invoiceId: string, voidDate: string): { invoice: Invoice; journals: JournalEntry[] } {
    this.assertDate(voidDate)
    this.assertOpen(voidDate)
    const invoice = this.requireInvoice(invoiceId)
    if (invoice.status !== "posted") {
      throw new InvoicingError(`Invoice ${invoiceId} is ${invoice.status}`)
    }
    if (invoice.payments.length > 0) {
      throw new InvoicingError(`Invoice ${invoiceId} has payments and cannot be voided`)
    }
    const originals = this.journals.filter((journal) => journal.source === invoiceId)
    if (originals.length === 0) {
      throw new InvoicingError(`Invoice ${invoiceId} has no journals to reverse`)
    }
    const originalPeriod = this.periodFor(invoice.invoice_date)
    const closedPeriodVoid = originalPeriod.status === "closed"
    const reversals = originals.map((journal, index) => {
      const reversal: JournalEntry = {
        id: `JE-${invoiceId.slice("INV-".length)}-V${index + 1}`,
        date: voidDate,
        source: invoiceId,
        memo: closedPeriodVoid
          ? `Adjusting entry: ${journal.memo}`
          : `Void: ${journal.memo}`,
        lines: journal.lines.map((line) => ({
          account: line.account,
          debit: line.credit,
          credit: line.debit,
        })),
      }
      this.assertJournal(reversal)
      return reversal
    })

    invoice.status = "voided"
    for (const line of invoice.lines) {
      if ((line.kind !== "labor" && line.kind !== "expense") || !line.source_id) continue
      const time = this.timeEntries.find((entry) => entry.id === line.source_id)
      if (time) {
        time.status = "unbilled"
        delete time.invoice_id
      }
      const expense = this.expenses.find((entry) => entry.id === line.source_id)
      if (expense) {
        expense.status = "unbilled"
        delete expense.invoice_id
      }
    }
    const project = this.requireProject(invoice.project_id)
    if (project.contract_type === "hourly") {
      for (const row of project.billed_history ?? []) {
        if (row.invoice_id === invoiceId) row.voided = true
      }
      project.labor_billed_to_date = fromCents(
        (project.billed_history ?? [])
          .filter((row) => !row.voided)
          .reduce((total, row) => total + toCents(row.labor), 0),
      )
    }
    const client = this.requireClient(invoice.client_id)
    client.retainer_balance = fromCents(
      toCents(client.retainer_balance) + toCents(invoice.retainer_applied),
    )
    this.journals.push(...reversals)
    return { invoice: structuredClone(invoice), journals: structuredClone(reversals) }
  }

  closePeriod(periodId: string, asOf: string): AccountingPeriod {
    this.assertDate(asOf)
    const period = this.periods.find((item) => item.period === periodId)
    if (!period) throw new InvoicingError(`Unknown period ${periodId}`)
    if (period.status === "closed") {
      throw new InvoicingError(`Period ${periodId} is already closed`)
    }
    const closeOn = this.closeOn(period)
    if (asOf < closeOn) {
      throw new InvoicingError(`Period ${periodId} cannot close before ${closeOn}`)
    }
    period.status = "closed"
    this.openFollowingPeriod(period)
    return structuredClone(period)
  }

  inspect() {
    return {
      currency: this.defaultCurrency,
      today: this.today,
      clients: structuredClone(this.clients),
      projects: structuredClone(this.projects),
      invoices: structuredClone(this.invoices),
      credits: structuredClone(this.credits),
      journals: structuredClone(this.journals),
      timeEntries: structuredClone(this.timeEntries),
      expenses: structuredClone(this.expenses),
      periods: structuredClone(this.periods),
    }
  }

  private draftHourly(
    project: Project,
    from: string,
    to: string,
    retainerAvailable: number | undefined,
  ): Invoice {
    const billMax = project.bill_max
    if (!billMax || billMax.applies_to !== "labor") {
      throw new InvoicingError(`Bill max on ${project.id} must apply to labor`)
    }
    const lines: DocumentLine[] = []
    let laborNet = 0
    for (const row of this.usageRows(project.id, from, to)) {
      if (row.kind === "time") {
        const entry = this.timeEntries.find((item) => item.id === row.id)
        if (!entry) continue
        const employee = this.requireEmployee(entry.employee_id)
        const gross = productCents(entry.hours, employee.bill_rate)
        lines.push({
          source_id: entry.id,
          kind: "labor",
          description: entry.description,
          quantity: entry.hours,
          rate: employee.bill_rate,
          amount: fromCents(gross),
          taxable: false,
        })
        const writeDown = entry.write_down_pct
          ? percentCents(gross, entry.write_down_pct)
          : 0
        if (writeDown > 0) {
          lines.push({
            source_id: entry.id,
            kind: "write_down",
            description: `Write-down ${entry.write_down_pct}%`,
            quantity: 1,
            rate: fromCents(-writeDown),
            amount: fromCents(-writeDown),
            taxable: false,
          })
        }
        laborNet += gross - writeDown
      } else {
        const expense = this.expenses.find((item) => item.id === row.id)
        if (!expense) continue
        const markup = percentCents(toCents(expense.cost), expense.markup_pct)
        const gross = toCents(expense.cost) + markup
        lines.push({
          source_id: expense.id,
          kind: "expense",
          description: titleCase(expense.category),
          quantity: 1,
          rate: fromCents(gross),
          amount: fromCents(gross),
          taxable: true,
        })
        const writeDown = expense.write_down_pct
          ? percentCents(gross, expense.write_down_pct)
          : 0
        if (writeDown > 0) {
          lines.push({
            source_id: expense.id,
            kind: "write_down",
            description: `Write-down ${expense.write_down_pct}%`,
            quantity: 1,
            rate: fromCents(-writeDown),
            amount: fromCents(-writeDown),
            taxable: true,
          })
        }
      }
    }

    const capRemaining = Math.max(
      0,
      toCents(billMax.amount) - toCents(project.labor_billed_to_date ?? 0),
    )
    const overage = Math.max(0, laborNet - capRemaining)
    if (overage > 0) {
      lines.push({
        kind: "overage",
        description: "Labor over bill max",
        quantity: 1,
        rate: fromCents(-overage),
        amount: fromCents(-overage),
        taxable: false,
      })
    }
    return this.finishInvoice(project, to, lines, retainerAvailable)
  }

  private draftFixedFee(
    project: Project,
    from: string,
    to: string,
    retainerAvailable: number | undefined,
  ): BillingDocument {
    if (this.usageRows(project.id, from, to).length > 0) {
      throw new InvoicingError(
        `Fixed-fee project ${project.id} has usage in range. How usage overages interact with percent complete is not decided.`,
      )
    }
    const setDate = project.percent_complete_set_by?.match(/\d{4}-\d{2}-\d{2}/)?.[0]
    const changeInRange = setDate ? setDate >= from && setDate <= to : true
    const current = project.percent_complete_current ?? 0
    const billed = project.percent_complete_billed ?? 0
    const fee = project.fee ?? 0
    if (changeInRange && current < billed) {
      const amount = fromCents(percentCents(toCents(fee), billed - current))
      const line: DocumentLine = {
        kind: "percent_complete_overage",
        description: `Percent complete reduced from ${billed}% to ${current}%`,
        quantity: 1,
        rate: amount,
        amount,
        taxable: false,
      }
      const creditMemo: CreditMemo = {
        document_type: "credit",
        id: null,
        client_id: project.client_id,
        project_id: project.id,
        credit_date: to,
        status: "draft",
        lines: [line],
        subtotal: amount,
        tax: 0,
        total: amount,
        retainer_applied: 0,
        credit_amount: amount,
      }
      this.assertPrinted(creditMemo)
      return creditMemo
    }
    if (changeInRange && current > billed) {
      const delta = percentCents(toCents(fee), current - billed)
      const line: DocumentLine = {
        kind: "fee",
        description: `Percent complete from ${billed}% to ${current}%`,
        quantity: 1,
        rate: fromCents(delta),
        amount: fromCents(delta),
        taxable: false,
      }
      return this.finishInvoice(project, to, [line], retainerAvailable)
    }
    return this.finishInvoice(project, to, [], 0)
  }

  private finishInvoice(
    project: Project,
    invoiceDate: string,
    lines: DocumentLine[],
    retainerAvailable: number | undefined,
  ): Invoice {
    const subtotalCents = sumCents(lines.map((line) => line.amount))
    const taxableCents = sumCents(lines.filter((line) => line.taxable).map((line) => line.amount))
    const taxCents = this.tax.applies_to.includes("expense")
      ? percentCents(taxableCents, this.tax.rate_pct)
      : 0
    const totalCents = subtotalCents + taxCents
    const client = this.requireClient(project.client_id)
    const available = !client.retainer_auto_apply
      ? 0
      : toCents(retainerAvailable ?? client.retainer_balance)
    const retainer = Math.max(0, Math.min(available, Math.max(0, totalCents)))
    const invoice: Invoice = {
      document_type: "invoice",
      id: null,
      client_id: project.client_id,
      project_id: project.id,
      invoice_date: invoiceDate,
      status: "draft",
      lines,
      subtotal: fromCents(subtotalCents),
      tax: fromCents(taxCents),
      total: fromCents(totalCents),
      retainer_applied: fromCents(retainer),
      amount_due: fromCents(totalCents - retainer),
      payments: [],
    }
    this.assertPrinted(invoice)
    return invoice
  }

  private commitInvoice(draft: Invoice): Invoice {
    const invoice: Invoice = {
      ...structuredClone(draft),
      id: this.nextNumberedId("INV-", this.invoices.map((item) => item.id ?? "")),
      status: "posted",
    }
    const journals = this.invoiceJournals(invoice)
    for (const line of invoice.lines) {
      if ((line.kind !== "labor" && line.kind !== "expense") || !line.source_id) continue
      const time = this.timeEntries.find((entry) => entry.id === line.source_id)
      if (time) {
        time.status = "billed"
        time.invoice_id = invoice.id ?? undefined
      }
      const expense = this.expenses.find((entry) => entry.id === line.source_id)
      if (expense) {
        expense.status = "billed"
        expense.invoice_id = invoice.id ?? undefined
      }
    }
    const project = this.requireProject(invoice.project_id)
    if (project.contract_type === "hourly") {
      const billable = sumCents(
        invoice.lines
          .filter((line) => !line.taxable)
          .map((line) => line.amount),
      )
      project.billed_history = project.billed_history ?? []
      project.billed_history.push({ invoice_id: invoice.id ?? undefined, labor: fromCents(billable) })
      project.labor_billed_to_date = fromCents(
        project.billed_history
          .filter((row) => !row.voided)
          .reduce((total, row) => total + toCents(row.labor), 0),
      )
    } else {
      const fee = sumCents(
        invoice.lines.filter((line) => line.kind === "fee").map((line) => line.amount),
      )
      project.billed_to_date = fromCents(toCents(project.billed_to_date ?? 0) + fee)
      project.percent_complete_billed = project.percent_complete_current
    }
    const client = this.requireClient(invoice.client_id)
    client.retainer_balance = fromCents(
      toCents(client.retainer_balance) - toCents(invoice.retainer_applied),
    )
    this.invoices.push(invoice)
    this.journals.push(...journals)
    return structuredClone(invoice)
  }

  private commitCredit(draft: CreditMemo): CreditMemo {
    const credit: CreditMemo = {
      ...structuredClone(draft),
      id: this.nextNumberedId("CM-", this.credits.map((item) => item.id ?? "")),
      status: "posted",
    }
    const journal: JournalEntry = {
      id: `JE-${credit.id}-1`,
      date: credit.credit_date,
      source: credit.id ?? "",
      memo: `Credit percent-complete overage ${credit.id}`,
      lines: [
        { account: "4000", debit: credit.credit_amount, credit: 0 },
        { account: "2300", debit: 0, credit: credit.credit_amount },
      ],
    }
    this.assertJournal(journal)
    const project = this.requireProject(credit.project_id)
    project.billed_to_date = fromCents(
      toCents(project.billed_to_date ?? 0) - toCents(credit.credit_amount),
    )
    project.percent_complete_billed = project.percent_complete_current
    this.credits.push(credit)
    this.journals.push(journal)
    return structuredClone(credit)
  }

  private invoiceJournals(invoice: Invoice): JournalEntry[] {
    const labor = fromCents(
      sumCents(
        invoice.lines
          .filter((line) => line.kind === "labor" || line.kind === "fee")
          .map((line) => line.amount),
      ),
    )
    const expense = fromCents(
      sumCents(invoice.lines.filter((line) => line.kind === "expense").map((line) => line.amount)),
    )
    const adjustmentCents = sumCents(
      invoice.lines
        .filter((line) => line.kind === "write_down" || line.kind === "overage")
        .map((line) => line.amount),
    )
    if (adjustmentCents > 0) {
      throw new InvoicingError("Billing adjustments must reduce the invoice")
    }
    const lines = [{ account: "1200", debit: invoice.total, credit: 0 }]
    if (adjustmentCents < 0) {
      lines.push({ account: "4900", debit: fromCents(-adjustmentCents), credit: 0 })
    }
    if (toCents(labor) !== 0) lines.push({ account: "4000", debit: 0, credit: labor })
    if (toCents(expense) !== 0) lines.push({ account: "4100", debit: 0, credit: expense })
    if (toCents(invoice.tax) !== 0) lines.push({ account: "2100", debit: 0, credit: invoice.tax })
    const posting: JournalEntry = {
      id: `JE-${(invoice.id ?? "").slice("INV-".length)}-1`,
      date: invoice.invoice_date,
      source: invoice.id ?? "",
      memo: `Post invoice ${invoice.id}`,
      lines,
    }
    this.assertJournal(posting)
    const journals = [posting]
    if (toCents(invoice.retainer_applied) > 0) {
      const retainer: JournalEntry = {
        id: `JE-${(invoice.id ?? "").slice("INV-".length)}-2`,
        date: invoice.invoice_date,
        source: invoice.id ?? "",
        memo: `Apply retainer to ${invoice.id}`,
        lines: [
          { account: "2200", debit: invoice.retainer_applied, credit: 0 },
          { account: "1200", debit: 0, credit: invoice.retainer_applied },
        ],
      }
      this.assertJournal(retainer)
      journals.push(retainer)
    }
    return journals
  }

  private usageRows(projectId: string, from: string, to: string): UsageRow[] {
    const rows: UsageRow[] = []
    for (const entry of this.timeEntries) {
      if (entry.project_id === projectId && entry.status === "unbilled" && entry.date >= from && entry.date <= to) {
        rows.push({ date: entry.date, id: entry.id, kind: "time" })
      }
    }
    for (const expense of this.expenses) {
      if (expense.project_id === projectId && expense.status === "unbilled" && expense.date >= from && expense.date <= to) {
        rows.push({ date: expense.date, id: expense.id, kind: "expense" })
      }
    }
    rows.sort((left, right) => {
      if (left.date !== right.date) return left.date < right.date ? -1 : 1
      if (left.kind !== right.kind) return left.kind === "time" ? -1 : 1
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
    })
    return rows
  }

  private assertPrinted(document: BillingDocument): void {
    const lineCents = sumCents(document.lines.map((line) => line.amount))
    const total = lineCents + toCents(document.tax)
    if (total !== toCents(document.total) || lineCents !== toCents(document.subtotal)) {
      throw new InvoicingError("Printed total does not equal the visible lines plus tax")
    }
    if (document.document_type === "invoice") {
      if (toCents(document.total) - toCents(document.retainer_applied) !== toCents(document.amount_due)) {
        throw new InvoicingError("Amount due does not equal total minus retainer")
      }
    }
  }

  private assertJournal(journal: JournalEntry): void {
    let debit = 0
    let credit = 0
    for (const line of journal.lines) {
      if (!this.accounts.some((account) => account.number === line.account)) {
        throw new InvoicingError(`Unknown account ${line.account}`)
      }
      if (line.debit < 0 || line.credit < 0 || (line.debit > 0 && line.credit > 0)) {
        throw new InvoicingError(`Journal line on ${line.account} must be a debit or a credit`)
      }
      debit += toCents(line.debit)
      credit += toCents(line.credit)
    }
    if (debit === 0 || debit !== credit) {
      throw new InvoicingError(`Journal ${journal.id} is out of balance`)
    }
  }

  private assertOpen(date: string): AccountingPeriod {
    const period = this.periodFor(date)
    if (period.status !== "open") {
      throw new InvoicingError(`Cannot post into closed period ${period.period}`)
    }
    return period
  }

  private periodFor(date: string): AccountingPeriod {
    const period = this.periods.find((item) => date >= item.start && date <= item.end)
    if (!period) throw new InvoicingError(`No accounting period covers ${date}`)
    return period
  }

  private openFollowingPeriod(period: AccountingPeriod): void {
    const [yearText, monthText] = period.period.split("-")
    const year = Number(yearText)
    const month = Number(monthText)
    const nextMonth = month === 12 ? 1 : month + 1
    const nextYear = month === 12 ? year + 1 : year
    const id = `${nextYear}-${String(nextMonth).padStart(2, "0")}`
    if (this.periods.some((item) => item.period === id)) return
    const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate()
    this.periods.push({
      period: id,
      start: `${id}-01`,
      end: `${id}-${String(lastDay).padStart(2, "0")}`,
      status: "open",
    })
  }

  private closeOn(period: AccountingPeriod): string {
    const [yearText, monthText] = period.period.split("-")
    const year = Number(yearText)
    const month = Number(monthText)
    const nextMonth = month === 12 ? 1 : month + 1
    const nextYear = month === 12 ? year + 1 : year
    return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(this.periodCloseDay).padStart(2, "0")}`
  }

  private projectsInOrder(): Project[] {
    return this.projects.slice().sort((left, right) => (left.id < right.id ? -1 : 1))
  }

  private requireClient(id: string): Client {
    const client = this.clients.find((item) => item.id === id)
    if (!client) throw new InvoicingError(`Unknown client ${id}`)
    return client
  }

  private requireProject(id: string): Project {
    const project = this.projects.find((item) => item.id === id)
    if (!project) throw new InvoicingError(`Unknown project ${id}`)
    return project
  }

  private requireEmployee(id: string): Employee {
    const employee = this.employees.find((item) => item.id === id)
    if (!employee) throw new InvoicingError(`Unknown employee ${id}`)
    return employee
  }

  private requireInvoice(id: string): Invoice {
    const invoice = this.invoices.find((item) => item.id === id)
    if (!invoice) throw new InvoicingError(`Unknown invoice ${id}`)
    return invoice
  }

  private rejectDuplicate(rows: Array<{ id?: string; number?: string }>, id: string, label: string): void {
    if (rows.some((row) => row.id === id || row.number === id)) {
      throw new InvoicingError(`${label} ${id} already exists and cannot be corrected`)
    }
  }

  private nextNumberedId(prefix: string, existing: string[]): string {
    const numbers = existing
      .filter((id) => id.startsWith(prefix))
      .map((id) => Number(id.slice(prefix.length)))
      .filter((value) => Number.isInteger(value))
    const next = Math.max(prefix === "INV-" ? 1000 : 1000, ...numbers, 1000) + 1
    return `${prefix}${next}`
  }

  private assertDate(value: string): void {
    if (!DATE.test(value)) throw new InvoicingError(`Invalid date ${value}`)
  }

  private assertRange(from: string, to: string): void {
    this.assertDate(from)
    this.assertDate(to)
    if (from > to) throw new InvoicingError(`Range ${from} through ${to} is reversed`)
  }

  private isEmpty(): boolean {
    return (
      this.clients.length === 0 &&
      this.projects.length === 0 &&
      this.invoices.length === 0 &&
      this.timeEntries.length === 0
    )
  }
}

function titleCase(value: string): string {
  return value.length === 0 ? value : value[0].toUpperCase() + value.slice(1)
}
