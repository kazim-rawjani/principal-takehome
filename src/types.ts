export interface AccountingPeriod {
  period: string
  start: string
  end: string
  status: "open" | "closed"
}

export interface Account {
  number: string
  name: string
  type: string
}

export interface Tax {
  rate_pct: number
  applies_to: string[]
  note?: string
}

export interface Client {
  id: string
  name: string
  retainer_balance: number
  retainer_auto_apply: boolean
  currency?: string
}

export interface Employee {
  id: string
  name: string
  bill_rate: number
}

export interface BilledHistory {
  through?: string
  invoice_id?: string
  labor: number
  voided?: boolean
}

export interface Project {
  id: string
  name: string
  client_id: string
  contract_type: "hourly" | "fixed_fee"
  bill_max?: { amount: number; applies_to: string }
  labor_billed_to_date?: number
  billed_history?: BilledHistory[]
  fee?: number
  percent_complete_billed?: number
  billed_to_date?: number
  percent_complete_current?: number
  percent_complete_set_by?: string
}

export interface TimeEntry {
  id: string
  date: string
  project_id: string
  employee_id: string
  hours: number
  description: string
  status: "unbilled" | "billed"
  invoice_id?: string
  write_down_pct?: number
}

export interface Expense {
  id: string
  date: string
  project_id: string
  category: string
  cost: number
  markup_pct: number
  status: "unbilled" | "billed"
  invoice_id?: string
  write_down_pct?: number
}

export interface DocumentLine {
  source_id?: string
  kind: "labor" | "expense" | "write_down" | "overage" | "fee" | "percent_complete_overage"
  description: string
  quantity: number
  rate: number
  amount: number
  taxable: boolean
}

export interface Payment {
  id: string
  date: string
  amount: number
  merchant_fee?: number
}

export interface Invoice {
  document_type: "invoice"
  id: string | null
  client_id: string
  project_id: string
  invoice_date: string
  status: "draft" | "posted" | "voided"
  lines: DocumentLine[]
  subtotal: number
  tax: number
  total: number
  retainer_applied: number
  amount_due: number
  payments: Payment[]
}

export interface CreditMemo {
  document_type: "credit"
  id: string | null
  client_id: string
  project_id: string
  credit_date: string
  status: "draft" | "posted"
  lines: DocumentLine[]
  subtotal: number
  tax: number
  total: number
  retainer_applied: 0
  credit_amount: number
}

export type BillingDocument = Invoice | CreditMemo

export interface JournalLine {
  account: string
  debit: number
  credit: number
}

export interface JournalEntry {
  id: string
  date: string
  source: string
  memo: string
  lines: JournalLine[]
}

export interface Fixture {
  meta: { today: string; currency: string }
  accounting_periods: AccountingPeriod[]
  chart_of_accounts: Account[]
  tax: Tax
  client: Client
  employees: Employee[]
  projects: Project[]
  time_entries: TimeEntry[]
  expenses: Expense[]
  invoices: Array<Omit<Invoice, "document_type" | "status"> & { status: string }>
  journal_entries: JournalEntry[]
  rules: string[]
}

export interface ClientDataInput {
  currency?: string
  client?: Client
  employees?: Employee[]
  projects?: Project[]
  time_entries?: TimeEntry[]
  expenses?: Expense[]
  accounting_periods?: AccountingPeriod[]
  chart_of_accounts?: Account[]
  tax?: Tax
}

export interface EngineConfig {
  currency?: string
  periodCloseDay?: number
}
