import assert from "node:assert/strict"
import { test } from "node:test"
import { percentCents, productCents } from "../src/money.ts"

test("rounds the stored INV-1041 expense tax half-up to 4.54", () => {
  assert.equal(percentCents(5500, 8.25), 454)
})

test("rounds fractional hours to the cent on each line", () => {
  assert.equal(productCents(0.333333, 150), 5000)
  assert.equal(productCents(2.5, 150), 37500)
  assert.equal(productCents(1.75, 125), 21875)
  assert.equal(productCents(0.45, 125), 5625)
  assert.equal(productCents(0.75, 150), 11250)
})

test("rounds a 20 percent write-down and a 10 percent markup in cents", () => {
  assert.equal(percentCents(37500, 20), 7500)
  assert.equal(percentCents(8000, 10), 800)
  assert.equal(percentCents(25520, 8.25), 2105)
})
