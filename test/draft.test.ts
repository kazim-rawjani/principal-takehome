import assert from "node:assert/strict"
import { test } from "node:test"
import { cents, engineWithFixture, loadFixture } from "./helpers.ts"
import { InvoicingEngine } from "../src/engine.ts"

const APRIL = ["2026-04-01", "2026-04-14"] as const

test("PRJ-A April draft shows gross lines, write-downs, and one labor overage", () => {
  const engine = engineWithFixture()
  const before = engine.inspect()
  const draft = engine.draft("PRJ-A", ...APRIL)
  assert.equal(draft.document_type, "invoice")
  if (draft.document_type !== "invoice") return

  assert.deepEqual(
    draft.lines.map((line) => [line.kind, cents(line.amount)]),
    [
      ["labor", 5000],
      ["labor", 5000],
      ["expense", 4400],
      ["labor", 5000],
      ["labor", 37500],
      ["expense", 8800],
      ["write_down", -880],
      ["labor", 21875],
      ["labor", 37500],
      ["write_down", -7500],
      ["expense", 13200],
      ["labor", 5625],
      ["labor", 11250],
      ["overage", -61250],
    ],
  )
  assert.equal(cents(draft.subtotal), 85520)
  assert.equal(cents(draft.tax), 2105)
  assert.equal(cents(draft.total), 87625)
  assert.equal(cents(draft.retainer_applied), 50000)
  assert.equal(cents(draft.amount_due), 37625)
  assert.equal(
    cents(draft.total),
    draft.lines.reduce((sum, line) => sum + cents(line.amount), 0) + cents(draft.tax),
  )
  assert.equal(draft.lines.filter((line) => line.taxable).every((line) => line.kind !== "labor"), true)
  assert.deepEqual(engine.inspect().clients, before.clients)
  assert.equal(engine.inspect().timeEntries.filter((entry) => entry.status === "unbilled").length, 8)
})

test("PRJ-B April draft is a credit memo for the percent-complete decrease", () => {
  const draft = engineWithFixture().draft("PRJ-B", ...APRIL)
  assert.equal(draft.document_type, "credit")
  if (draft.document_type !== "credit") return
  assert.equal(draft.lines.length, 1)
  assert.equal(draft.lines[0]?.kind, "percent_complete_overage")
  assert.equal(cents(draft.total), 250000)
  assert.equal(cents(draft.tax), 0)
  assert.equal(cents(draft.credit_amount), 250000)
  assert.equal(draft.retainer_applied, 0)
})

test("the percent-complete credit is omitted when the range excludes the PM update", () => {
  const draft = engineWithFixture().draft("PRJ-B", "2026-04-01", "2026-04-12")
  assert.equal(draft.document_type, "invoice")
  if (draft.document_type !== "invoice") return
  assert.equal(draft.lines.length, 0)
})

test("draftRange applies the retainer to PRJ-A and leaves the credit untouched", () => {
  const documents = engineWithFixture().draftRange(...APRIL)
  assert.equal(documents.length, 2)
  const invoice = documents[0]
  const credit = documents[1]
  assert.equal(invoice?.document_type, "invoice")
  assert.equal(credit?.document_type, "credit")
  if (invoice?.document_type !== "invoice" || credit?.document_type !== "credit") return
  assert.equal(cents(invoice.retainer_applied), 50000)
  assert.equal(credit.retainer_applied, 0)
})

test("expenses stay outside the labor cap and labor is not taxed", () => {
  const fixture = loadFixture()
  fixture.time_entries = fixture.time_entries.filter((entry) => entry.id === "TE-0401")
  fixture.expenses = fixture.expenses.filter((expense) => expense.id === "EX-0401")
  const project = fixture.projects.find((item) => item.id === "PRJ-A")
  if (!project) throw new Error("missing PRJ-A")
  project.labor_billed_to_date = 0
  project.billed_history = []
  const engine = new InvoicingEngine()
  engine.loadFixture(fixture)
  const draft = engine.draft("PRJ-A", ...APRIL)
  assert.equal(draft.document_type, "invoice")
  if (draft.document_type !== "invoice") return
  assert.equal(draft.lines.some((line) => line.kind === "overage"), false)
  assert.equal(cents(draft.tax), 363)
  assert.equal(draft.lines.find((line) => line.kind === "labor")?.taxable, false)
  assert.equal(draft.lines.find((line) => line.kind === "expense")?.taxable, true)
})

test("a fixed-fee increase is an invoice for the delta, and retainer can be turned off", () => {
  const fixture = loadFixture()
  fixture.client.retainer_auto_apply = false
  const project = fixture.projects.find((item) => item.id === "PRJ-B")
  if (!project) throw new Error("missing PRJ-B")
  project.percent_complete_current = 70
  const engine = new InvoicingEngine()
  engine.loadFixture(fixture)
  const draft = engine.draft("PRJ-B", ...APRIL)
  assert.equal(draft.document_type, "invoice")
  if (draft.document_type !== "invoice") return
  assert.equal(draft.lines[0]?.kind, "fee")
  assert.equal(cents(draft.total), 500000)
  assert.equal(draft.retainer_applied, 0)
  assert.equal(cents(draft.amount_due), 500000)
})

test("fixed-fee usage in the range is rejected until product decides the overage", () => {
  const fixture = loadFixture()
  fixture.time_entries.push({
    id: "TE-B",
    date: "2026-04-04",
    project_id: "PRJ-B",
    employee_id: "EMP-1",
    hours: 1,
    description: "Extra workshop",
    status: "unbilled",
  })
  const engine = new InvoicingEngine()
  engine.loadFixture(fixture)
  assert.throws(() => engine.draft("PRJ-B", ...APRIL), /Fixed-fee project PRJ-B has usage/)
})
