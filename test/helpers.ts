import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { InvoicingEngine } from "../src/engine.ts"
import { toCents } from "../src/money.ts"
import type { Fixture } from "../src/types.ts"

export function loadFixture(): Fixture {
  const path = join(dirname(fileURLToPath(import.meta.url)), "..", "fixture.json")
  return JSON.parse(readFileSync(path, "utf8")) as Fixture
}

export function engineWithFixture(): InvoicingEngine {
  const engine = new InvoicingEngine()
  engine.loadFixture(loadFixture())
  return engine
}

export function cents(amount: number): number {
  return toCents(amount)
}
