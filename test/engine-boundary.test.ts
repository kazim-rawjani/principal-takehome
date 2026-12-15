import assert from "node:assert/strict"
import { test } from "node:test"
import { InvoicingEngine, InvoicingError } from "../src/engine.ts"
import { loadFixture } from "./helpers.ts"

test("currency is per client and is not converted", () => {
  const loaded = new InvoicingEngine({ currency: "EUR" })
  loaded.loadFixture(loadFixture())
  assert.equal(loaded.inspect().clients[0]?.currency, "USD")

  const open = new InvoicingEngine()
  open.acceptClientData({
    currency: "EUR",
    client: { id: "CL-1", name: "Other", retainer_balance: 0, retainer_auto_apply: false },
    employees: [{ id: "E-1", name: "E", bill_rate: 100 }],
    projects: [
      {
        id: "P-1",
        name: "Other work",
        client_id: "CL-1",
        contract_type: "hourly",
        bill_max: { amount: 1000, applies_to: "labor" },
        labor_billed_to_date: 0,
        billed_history: [],
      },
    ],
  })
  assert.equal(open.inspect().clients[0]?.currency, "EUR")
  assert.throws(
    () =>
      open.acceptClientData({
        currency: "USD",
        time_entries: [
          {
            id: "T-1",
            date: "2026-04-01",
            project_id: "P-1",
            employee_id: "E-1",
            hours: 1,
            description: "Other currency",
            status: "unbilled",
          },
        ],
      }),
    /No conversion from USD to EUR/,
  )
  assert.equal(open.inspect().timeEntries.length, 0)
})

test("entered rows cannot be corrected, and a restart drops state", () => {
  const engine = new InvoicingEngine()
  engine.loadFixture(loadFixture())
  assert.throws(() => engine.addTimeEntry(engine.inspect().timeEntries[0]!), /cannot be corrected/)
  engine.restart()
  assert.equal(engine.inspect().clients.length, 0)
  assert.equal(engine.inspect().invoices.length, 0)
  assert.equal(engine.inspect().journals.length, 0)
  engine.loadFixture(loadFixture())
  assert.equal(engine.inspect().invoices.length, 1)
})

test("a period closes on the 1st of the next month and not before", () => {
  const engine = new InvoicingEngine()
  engine.loadFixture(loadFixture())
  assert.throws(() => engine.closePeriod("2026-04", "2026-04-14"), InvoicingError)
  assert.equal(engine.inspect().periods.find((period) => period.period === "2026-04")?.status, "open")
  const closed = engine.closePeriod("2026-04", "2026-05-01")
  assert.equal(closed.status, "closed")
  const may = engine.inspect().periods.find((period) => period.period === "2026-05")
  assert.equal(may?.status, "open")
  assert.equal(may?.start, "2026-05-01")
  assert.equal(may?.end, "2026-05-31")
  assert.throws(() => engine.runUpTo("2026-04-14"), /closed period/)
  assert.throws(() => engine.closePeriod("2026-03", "2026-04-01"), /already closed/)
})

test("runUpTo closes a period once the run date reaches its close day", () => {
  const fixture = loadFixture()
  fixture.accounting_periods.push({
    period: "2026-05",
    start: "2026-05-01",
    end: "2026-05-31",
    status: "open",
  })
  const engine = new InvoicingEngine()
  engine.loadFixture(fixture)
  const posted = engine.runUpTo("2026-05-01")
  assert.equal(engine.inspect().periods.find((period) => period.period === "2026-04")?.status, "closed")
  assert.equal(engine.inspect().periods.find((period) => period.period === "2026-05")?.status, "open")
  assert.equal(posted.some((document) => document.document_type === "invoice"), true)
  assert.throws(() => engine.runUpTo("2026-04-14"), /closed period/)
})

test("the close day can be configured", () => {
  const engine = new InvoicingEngine({ periodCloseDay: 15 })
  engine.loadFixture(loadFixture())
  assert.throws(() => engine.closePeriod("2026-04", "2026-05-14"), /cannot close before 2026-05-15/)
  assert.equal(engine.closePeriod("2026-04", "2026-05-15").status, "closed")
})

test("client-data input stays under 200ms at p99", () => {
  const fixture = loadFixture()
  const samples: number[] = []
  for (let index = 0; index < 200; index += 1) {
    const engine = new InvoicingEngine()
    const started = performance.now()
    engine.acceptClientData({
      currency: "USD",
      client: fixture.client,
      employees: fixture.employees,
      projects: fixture.projects,
      time_entries: fixture.time_entries,
      expenses: fixture.expenses,
      accounting_periods: fixture.accounting_periods,
      chart_of_accounts: fixture.chart_of_accounts,
      tax: fixture.tax,
    })
    samples.push(performance.now() - started)
  }
  samples.sort((left, right) => left - right)
  const p99 = samples[Math.floor(samples.length * 0.99)] ?? Number.POSITIVE_INFINITY
  assert.ok(p99 < 200, `p99 was ${p99.toFixed(2)}ms`)
})
