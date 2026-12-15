import assert from "node:assert/strict"
import { test } from "node:test"
import { InvoicingError } from "../src/engine.ts"
import type { JournalEntry } from "../src/types.ts"
import { cents, engineWithFixture, loadFixture } from "./helpers.ts"
import { InvoicingEngine } from "../src/engine.ts"

function journalCents(journal: JournalEntry): number {
  const debit = journal.lines.reduce((sum, line) => sum + cents(line.debit), 0)
  const credit = journal.lines.reduce((sum, line) => sum + cents(line.credit), 0)
  assert.equal(debit, credit)
  return debit
}

test("posting PRJ-A writes balanced journals and consumes the retainer and the cap", () => {
  const engine = engineWithFixture()
  const posted = engine.post("PRJ-A", "2026-04-01", "2026-04-14")
  assert.equal(posted.document_type, "invoice")
  if (posted.document_type !== "invoice") return
  assert.equal(posted.id, "INV-1042")
  assert.equal(posted.status, "posted")

  const state = engine.inspect()
  const journals = state.journals.filter((journal) => journal.source === "INV-1042")
  assert.equal(journals.length, 2)
  const posting = journals[0]
  const retainer = journals[1]
  if (!posting || !retainer) return
  assert.deepEqual(
    posting.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["1200", 87625, 0],
      ["4900", 69630, 0],
      ["4000", 0, 128750],
      ["4100", 0, 26400],
      ["2100", 0, 2105],
    ],
  )
  assert.deepEqual(
    retainer.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["2200", 50000, 0],
      ["1200", 0, 50000],
    ],
  )
  journalCents(posting)
  journalCents(retainer)
  assert.equal(cents(state.clients[0]?.retainer_balance ?? -1), 0)
  assert.equal(cents(state.projects.find((project) => project.id === "PRJ-A")?.labor_billed_to_date ?? -1), 1_000_000)
  assert.equal(state.timeEntries.find((entry) => entry.id === "TE-0406")?.status, "billed")
  assert.equal(state.timeEntries.find((entry) => entry.id === "TE-0301")?.status, "billed")
})

test("runUpTo posts the April invoice and the PRJ-B credit, then does not bill them again", () => {
  const engine = engineWithFixture()
  const posted = engine.runUpTo("2026-04-14")
  assert.equal(posted.length, 2)
  assert.equal(posted[0]?.document_type, "invoice")
  assert.equal(posted[1]?.document_type, "credit")
  if (posted[1]?.document_type !== "credit") return
  assert.equal(posted[1].id, "CM-1001")
  assert.equal(cents(posted[1].credit_amount), 250000)

  const state = engine.inspect()
  const project = state.projects.find((item) => item.id === "PRJ-B")
  assert.equal(project?.percent_complete_billed, 55)
  assert.equal(cents(project?.billed_to_date ?? -1), 2_750_000)
  const creditJournal = state.journals.find((journal) => journal.source === "CM-1001")
  assert.deepEqual(
    creditJournal?.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["4000", 250000, 0],
      ["2300", 0, 250000],
    ],
  )
  assert.equal(state.periods.find((period) => period.period === "2026-04")?.status, "open")
  assert.equal(engine.runUpTo("2026-04-14").length, 0)
})

test("running up to an earlier day bills only that day, and the next run bills the rest", () => {
  const engine = engineWithFixture()
  const first = engine.runUpTo("2026-04-03")
  assert.equal(first.length, 1)
  const early = first[0]
  if (early?.document_type !== "invoice") return
  assert.equal(cents(early.total), 19763)
  assert.equal(cents(early.amount_due), 0)

  const second = engine.runUpTo("2026-04-14")
  assert.equal(second.length, 2)
  const rest = second[0]
  const credit = second[1]
  if (rest?.document_type !== "invoice" || credit?.document_type !== "credit") return
  assert.equal(cents(rest.amount_due), 37625)
  assert.equal(cents(credit.credit_amount), 250000)
  const billed = engine.inspect().timeEntries.filter((entry) => entry.status === "billed" && entry.date >= "2026-04-01")
  assert.equal(billed.length, 8)
})

test("voiding INV-1041 reverses it in the open period and restores what it changed", () => {
  const engine = engineWithFixture()
  const result = engine.voidInvoice("INV-1041", "2026-04-14")
  assert.equal(result.invoice.status, "voided")
  assert.equal(result.journals.length, 2)
  assert.equal(result.journals.every((journal) => journal.date === "2026-04-14"), true)
  assert.equal(result.journals.every((journal) => journal.memo.startsWith("Adjusting entry:")), true)
  assert.deepEqual(
    result.journals[0]?.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["1200", 0, 105954],
      ["4000", 100000, 0],
      ["4100", 5500, 0],
      ["2100", 454, 0],
    ],
  )
  assert.deepEqual(
    result.journals[1]?.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["2200", 0, 20000],
      ["1200", 20000, 0],
    ],
  )
  for (const journal of result.journals) journalCents(journal)

  const state = engine.inspect()
  const originals = state.journals.filter((journal) => journal.id === "JE-1041-1" || journal.id === "JE-1041-2")
  assert.equal(originals.length, 2)
  assert.equal(originals.every((journal) => journal.date === "2026-03-18"), true)
  assert.equal(cents(state.clients[0]?.retainer_balance ?? -1), 70000)
  assert.equal(cents(state.projects.find((project) => project.id === "PRJ-A")?.labor_billed_to_date ?? -1), 840000)
  assert.equal(state.timeEntries.find((entry) => entry.id === "TE-0301")?.status, "unbilled")
  assert.equal(state.expenses.find((expense) => expense.id === "EX-0301")?.status, "unbilled")
  assert.equal(state.timeEntries.find((entry) => entry.id === "TE-0301")?.invoice_id, undefined)
})

test("void and post refuse a closed period, and a second void is refused", () => {
  const engine = engineWithFixture()
  assert.throws(() => engine.voidInvoice("INV-1041", "2026-03-18"), InvoicingError)
  assert.equal(engine.inspect().invoices[0]?.status, "posted")
  assert.throws(() => engine.runUpTo("2026-03-31"), /closed period/)

  const fixture = loadFixture()
  fixture.time_entries.push({
    id: "TE-CLOSED",
    date: "2026-03-20",
    project_id: "PRJ-A",
    employee_id: "EMP-1",
    hours: 1,
    description: "Closed period work",
    status: "unbilled",
  })
  const closed = new InvoicingEngine()
  closed.loadFixture(fixture)
  assert.throws(() => closed.post("PRJ-A", "2026-03-20", "2026-03-20"), /closed period/)
  assert.equal(closed.inspect().timeEntries.find((entry) => entry.id === "TE-CLOSED")?.status, "unbilled")

  engine.voidInvoice("INV-1041", "2026-04-14")
  assert.throws(() => engine.voidInvoice("INV-1041", "2026-04-14"), /voided/)
})

test("a payment posts cash to accounts receivable, and a paid invoice cannot be voided", () => {
  const engine = engineWithFixture()
  const posted = engine.post("PRJ-A", "2026-04-01", "2026-04-14")
  if (posted.document_type !== "invoice" || !posted.id) return
  const payment = engine.applyPayment({
    invoiceId: posted.id,
    date: "2026-04-14",
    amount: 376.25,
    merchantFee: 10,
  })
  assert.deepEqual(
    payment.journal.lines.map((line) => [line.account, cents(line.debit), cents(line.credit)]),
    [
      ["1100", 37625, 0],
      ["1200", 0, 37625],
      ["6100", 1000, 0],
      ["1100", 0, 1000],
    ],
  )
  journalCents(payment.journal)
  assert.throws(() => engine.voidInvoice(posted.id ?? "", "2026-04-14"), /payments/)
  assert.throws(
    () => engine.applyPayment({ invoiceId: posted.id ?? "", date: "2026-04-14", amount: 1 }),
    /open balance/,
  )
})
