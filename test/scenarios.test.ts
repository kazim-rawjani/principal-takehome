import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import type { BillingDocument } from "../src/types.ts"
import { cents, engineWithFixture } from "./helpers.ts"

interface DraftExpect {
  document_type: string
  subtotal_cents: number
  tax_cents: number
  total_cents: number
  retainer_applied_cents?: number
  amount_due_cents?: number
  credit_amount_cents?: number
  line_amounts_cents: number[]
}

interface ScenarioFile {
  cases: Array<{
    name: string
    operation: "draft" | "void"
    project_id?: string
    from?: string
    to?: string
    invoice_id?: string
    void_date?: string
    expect: DraftExpect & {
      status?: string
      reversal_count?: number
      reversal_date?: string
      retainer_balance_cents?: number
      labor_billed_to_date_cents?: number
    }
  }>
}

test("scenario pool matches fixture.json billing cases", () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), "..", "scenarios", "billing-cases.json")
  const file = JSON.parse(readFileSync(path, "utf8")) as ScenarioFile
  for (const scenario of file.cases) {
    const engine = engineWithFixture()
    if (scenario.operation === "draft") {
      const document = engine.draft(scenario.project_id ?? "", scenario.from ?? "", scenario.to ?? "")
      expectDocument(document, scenario.expect, scenario.name)
      continue
    }
    const result = engine.voidInvoice(scenario.invoice_id ?? "", scenario.void_date ?? "")
    assert.equal(result.invoice.status, scenario.expect.status, scenario.name)
    assert.equal(result.journals.length, scenario.expect.reversal_count, scenario.name)
    assert.equal(result.journals.every((journal) => journal.date === scenario.expect.reversal_date), true, scenario.name)
    const state = engine.inspect()
    assert.equal(cents(state.clients[0]?.retainer_balance ?? NaN), scenario.expect.retainer_balance_cents, scenario.name)
    assert.equal(
      cents(state.projects.find((project) => project.id === "PRJ-A")?.labor_billed_to_date ?? NaN),
      scenario.expect.labor_billed_to_date_cents,
      scenario.name,
    )
  }
})

function expectDocument(document: BillingDocument, expected: DraftExpect, name: string): void {
  assert.equal(document.document_type, expected.document_type, name)
  assert.equal(cents(document.subtotal), expected.subtotal_cents, name)
  assert.equal(cents(document.tax), expected.tax_cents, name)
  assert.equal(cents(document.total), expected.total_cents, name)
  assert.deepEqual(
    document.lines.map((line) => cents(line.amount)),
    expected.line_amounts_cents,
    name,
  )
  const printed = document.lines.reduce((sum, line) => sum + cents(line.amount), 0) + cents(document.tax)
  assert.equal(printed, cents(document.total), name)
  if (document.document_type === "invoice") {
    assert.equal(cents(document.retainer_applied), expected.retainer_applied_cents, name)
    assert.equal(cents(document.amount_due), expected.amount_due_cents, name)
  } else {
    assert.equal(cents(document.credit_amount), expected.credit_amount_cents, name)
  }
}
