import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { InvoicingEngine } from "./engine.ts"
import { toCents } from "./money.ts"
import type { BillingDocument, Fixture, JournalEntry } from "./types.ts"

const fixture = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "fixture.json"), "utf8"),
) as Fixture

const from = "2026-04-01"
const to = fixture.meta.today

const drafts = new InvoicingEngine()
drafts.loadFixture(fixture)
printDocuments(drafts.draftRange(from, to))

const posted = new InvoicingEngine()
posted.loadFixture(fixture)
console.log("\nPosted by runUpTo(2026-04-14)")
for (const document of posted.runUpTo(to)) {
  console.log(`- ${documentLabel(document)}`)
}
for (const journal of posted.inspect().journals.filter((entry) => entry.date === to)) {
  printJournal(journal)
}

const voided = new InvoicingEngine()
voided.loadFixture(fixture)
const result = voided.voidInvoice("INV-1041", to)
console.log("\nVoid INV-1041")
console.log(`status ${result.invoice.status}; reversals dated ${to}; March journals kept`)
console.log(`retainer balance ${money(voided.inspect().clients[0]?.retainer_balance ?? 0)}`)
console.log(`PRJ-A labor billed to date ${money(voided.inspect().projects[0]?.labor_billed_to_date ?? 0)}`)
for (const journal of result.journals) printJournal(journal)

function printDocuments(documents: BillingDocument[]): void {
  console.log(`Drafts ${from} through ${to}`)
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
