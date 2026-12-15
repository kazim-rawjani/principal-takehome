import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { InvoicingEngine } from "./engine.ts"
import { toCents } from "./money.ts"
import type { BillingDocument, Fixture, JournalEntry } from "./types.ts"

const fixture = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "fixture.json"), "utf8"),
) as Fixture

const command = process.argv[2] ?? "help"
const from = flag("from", "2026-04-01")
const to = flag("to", fixture.meta.today)
const date = flag("date", fixture.meta.today)

const engine = new InvoicingEngine()
if (command !== "help") engine.loadFixture(fixture)

switch (command) {
  case "draft":
    printDocuments(engine.draftRange(from, to), `Drafts ${from} through ${to}`)
    break
  case "run": {
    console.log(`Run up to ${date}`)
    for (const document of engine.runUpTo(date)) console.log(`- ${documentLabel(document)}`)
    for (const journal of engine.inspect().journals.filter((entry) => entry.date >= from)) {
      printJournal(journal)
    }
    break
  }
  case "void": {
    const invoiceId = flag("invoice", "INV-1041")
    const result = engine.voidInvoice(invoiceId, date)
    console.log(`Void ${invoiceId} on ${date}: ${result.invoice.status}`)
    console.log(`retainer balance ${money(engine.inspect().clients[0]?.retainer_balance ?? 0)}`)
    for (const journal of result.journals) printJournal(journal)
    break
  }
  case "close": {
    const period = flag("period", "2026-04")
    const asOf = flag("as-of", "2026-05-01")
    const closed = engine.closePeriod(period, asOf)
    const opened = engine.inspect().periods.find((item) => item.start === nextMonthStart(closed.end))
    console.log(`Closed ${closed.period} as of ${asOf}`)
    if (opened) console.log(`Opened ${opened.period} ${opened.start} through ${opened.end}`)
    break
  }
  default:
    console.log(`Usage:
  npm run ledgerline -- draft [--from 2026-04-01] [--to 2026-04-14]
  npm run ledgerline -- run [--date 2026-04-14]
  npm run ledgerline -- void [--invoice INV-1041] [--date 2026-04-14]
  npm run ledgerline -- close [--period 2026-04] [--as-of 2026-05-01]

Each command starts from fixture.json. Nothing is saved after the process exits.`)
    if (command !== "help") process.exitCode = 1
}

function flag(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`)
  const value = index === -1 ? undefined : process.argv[index + 1]
  return value && !value.startsWith("--") ? value : fallback
}

function printDocuments(documents: BillingDocument[], title: string): void {
  console.log(title)
  for (const document of documents) {
    console.log(`\n${documentLabel(document)}`)
    for (const line of document.lines) {
      console.log(`  ${line.kind.padEnd(26)} ${line.description.padEnd(42)} ${money(line.amount).padStart(10)}`)
    }
    console.log(`  ${"subtotal".padEnd(69)} ${money(document.subtotal).padStart(10)}`)
    console.log(`  ${"tax".padEnd(69)} ${money(document.tax).padStart(10)}`)
    console.log(`  ${"total".padEnd(69)} ${money(document.total).padStart(10)}`)
    if (document.document_type === "invoice") {
      console.log(`  ${"retainer applied".padEnd(69)} ${money(document.retainer_applied).padStart(10)}`)
      console.log(`  ${"amount due".padEnd(69)} ${money(document.amount_due).padStart(10)}`)
    } else {
      console.log(`  ${"credit".padEnd(69)} ${money(document.credit_amount).padStart(10)}`)
    }
  }
}

function printJournal(journal: JournalEntry): void {
  const debit = journal.lines.reduce((sum, line) => sum + toCents(line.debit), 0)
  const credit = journal.lines.reduce((sum, line) => sum + toCents(line.credit), 0)
  console.log(`  ${journal.id} ${journal.date} ${journal.memo} debit ${money(debit / 100)} credit ${money(credit / 100)}`)
}

function documentLabel(document: BillingDocument): string {
  if (document.document_type === "credit") {
    return `${document.id ?? "draft"} credit ${document.project_id} ${document.credit_date}`
  }
  return `${document.id ?? "draft"} invoice ${document.project_id} ${document.invoice_date} ${document.status}`
}

function money(amount: number): string {
  return amount.toFixed(2)
}

function nextMonthStart(periodEnd: string): string {
  const [yearText, monthText, dayText] = periodEnd.split("-")
  const cursor = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText)))
  cursor.setUTCDate(cursor.getUTCDate() + 1)
  return cursor.toISOString().slice(0, 10)
}
