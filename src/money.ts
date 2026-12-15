/** Half-up integer division. Money math stays in cents so line totals match the printed invoice. */
export function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n
  const abs = negative ? -numerator : numerator
  const quotient = (abs + denominator / 2n) / denominator
  return negative ? -quotient : quotient
}

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error(`Amount is not finite: ${amount}`)
  }
  return Math.round(amount * 100)
}

export function fromCents(cents: number): number {
  return cents / 100
}

/** Product of two decimal numbers, rounded half-up to cents. */
export function productCents(left: number, right: number): number {
  const leftScaled = BigInt(Math.round(left * 1_000_000))
  const rightScaled = BigInt(Math.round(right * 100))
  return Number(divHalfUp(leftScaled * rightScaled, 1_000_000n))
}

/** `amountCents * percent / 100`, rounded half-up to cents. `percent` may be 8.25 or 20. */
export function percentCents(amountCents: number, percent: number): number {
  const scaledPercent = BigInt(Math.round(percent * 100))
  return Number(divHalfUp(BigInt(amountCents) * scaledPercent, 10_000n))
}

export function sumCents(amounts: number[]): number {
  return amounts.reduce((total, amount) => total + toCents(amount), 0)
}
