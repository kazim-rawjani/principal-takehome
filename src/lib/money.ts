/**
 * Exact BigInt decimal arithmetic and integer-cent (`Cents`) money helpers.
 *
 * Constitution Principle II forbids floating-point math for money calculations.
 * Every monetary operand is parsed into an exact base-10 integer coefficient
 * plus scale (`coef * 10^-scale`), operated on with `bigint`, and rounded to
 * integer cents (`$0.01`) using symmetric half-away-from-zero (commercial half-up).
 */

/** Exact integer cents (`100n === $1.00`). */
export type Cents = bigint;

/** Exact base-10 decimal representation: numerical value equals `coef * 10^(-scale)`. */
export interface Decimal {
  readonly coef: bigint;
  readonly scale: number;
}

const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

/**
 * Parses a finite number or base-10 numeric string into an exact `Decimal`.
 *
 * @param value - Numeric value or base-10 string (supports optional scientific notation).
 * @returns Exact `{ coef, scale }` representation with non-negative `scale`.
 * @throws {RangeError} When `value` is not a finite valid base-10 number.
 */
export function parseDecimal(value: number | string): Decimal {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Expected finite decimal number, received ${String(value)}`);
    }
    return parseDecimal(Object.is(value, -0) ? "0" : String(value));
  }

  const trimmed = value.trim();
  const match = DECIMAL_PATTERN.exec(trimmed);
  if (!match) {
    throw new RangeError(`Invalid decimal value: "${value}"`);
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2] ?? "0";
  const fracPart = match[3] ?? match[4] ?? "";
  const exp = match[5] !== undefined ? Number.parseInt(match[5], 10) : 0;

  if (!Number.isSafeInteger(exp)) {
    throw new RangeError(`Decimal exponent out of range: "${value}"`);
  }

  const digits = `${intPart}${fracPart}`;
  let coef = BigInt(digits) * sign;
  let scale = fracPart.length - exp;

  if (scale < 0) {
    coef *= 10n ** BigInt(-scale);
    scale = 0;
  }

  return { coef, scale };
}

/**
 * Creates a `Decimal` directly from integer cents (`5000n` -> `50.00`).
 *
 * @param cents - Exact integer cents.
 * @returns `Decimal` with `scale: 2`.
 */
export function centsToDecimal(cents: Cents): Decimal {
  return { coef: cents, scale: 2 };
}

/**
 * Adds two exact `Decimal` values without precision loss.
 *
 * @param a - Left operand.
 * @param b - Right operand.
 * @returns Exact sum `a + b`.
 */
export function addDecimal(a: Decimal, b: Decimal): Decimal {
  if (a.scale === b.scale) {
    return { coef: a.coef + b.coef, scale: a.scale };
  }
  if (a.scale < b.scale) {
    const factor = 10n ** BigInt(b.scale - a.scale);
    return { coef: a.coef * factor + b.coef, scale: b.scale };
  }
  const factor = 10n ** BigInt(a.scale - b.scale);
  return { coef: a.coef + b.coef * factor, scale: a.scale };
}

/**
 * Subtracts `b` from `a` without precision loss.
 *
 * @param a - Minuend.
 * @param b - Subtrahend.
 * @returns Exact difference `a - b`.
 */
export function subDecimal(a: Decimal, b: Decimal): Decimal {
  return addDecimal(a, { coef: -b.coef, scale: b.scale });
}

/**
 * Multiplies two exact `Decimal` values without precision loss.
 *
 * @param a - Left factor.
 * @param b - Right factor.
 * @returns Exact product `a * b`.
 */
export function mulDecimal(a: Decimal, b: Decimal): Decimal {
  return {
    coef: a.coef * b.coef,
    scale: a.scale + b.scale
  };
}

/**
 * Divides an exact `Decimal` by `10^power` without precision loss.
 * Useful for converting percentages (`rate_pct / 100`) exactly.
 *
 * @param value - Dividend.
 * @param power - Non-negative power of 10.
 * @returns Exact quotient `value / 10^power`.
 * @throws {RangeError} When `power` is negative or non-integer.
 */
export function divDecimalByPowerOf10(value: Decimal, power: number): Decimal {
  if (!Number.isInteger(power) || power < 0) {
    throw new RangeError(`Power of 10 must be a non-negative integer, received ${power}`);
  }
  return {
    coef: value.coef,
    scale: value.scale + power
  };
}

/**
 * Rounds an exact `Decimal` to integer cents (`$0.01`) using symmetric
 * half-away-from-zero (commercial half-up):
 * - `+49.99995 -> +5000n` (`$50.00`)
 * - `+4.5375   -> +454n`  (`$4.54`)
 * - `+2.475    -> +248n`  (`$2.48`)
 * - `-2.475    -> -248n`  (`-$2.48`)
 *
 * @param value - Exact `Decimal` to round to 2 decimal places.
 * @returns Rounded integer `Cents`.
 */
export function roundHalfUpToCents(value: Decimal): Cents {
  if (value.scale === 2) {
    return value.coef;
  }
  if (value.scale < 2) {
    return value.coef * 10n ** BigInt(2 - value.scale);
  }

  const divisor = 10n ** BigInt(value.scale - 2);
  const isNegative = value.coef < 0n;
  const absCoef = isNegative ? -value.coef : value.coef;
  let quotient = absCoef / divisor;
  const remainder = absCoef % divisor;

  if (remainder * 2n >= divisor) {
    quotient += 1n;
  }

  return isNegative ? -quotient : quotient;
}

/**
 * Rounds `amount * (percent / 100)` to integer cents using half-away-from-zero.
 * Shared by fixed-fee progress billing and workspace validation so
 * `billed_to_date` is checked against the same cent value the invoice uses.
 *
 * @param amount - Non-negative major-unit amount (for example a contract fee).
 * @param percent - Percentage in the `0..100` range.
 * @returns Exact integer cents.
 */
export function roundPercentOfAmount(amount: number, percent: number): Cents {
  return roundHalfUpToCents(
    divDecimalByPowerOf10(mulDecimal(parseDecimal(amount), parseDecimal(percent)), 2)
  );
}

/**
 * Converts a finite monetary amount (number or string) to exact integer `Cents`
 * rounded half-away-from-zero to 2 decimal places.
 *
 * @param amount - Monetary amount in major currency units (e.g., `55.00`).
 * @returns Exact integer `Cents` (`5500n`).
 */
export function amountToCents(amount: number | string): Cents {
  return roundHalfUpToCents(parseDecimal(amount));
}

/**
 * Formats exact integer `Cents` as a fixed 2-decimal-place string (e.g., `"-612.50"`).
 *
 * @param cents - Exact integer cents.
 * @returns Canonical 2-decimal-place string.
 */
export function formatCents(cents: Cents): string {
  const isNegative = cents < 0n;
  const absCents = isNegative ? -cents : cents;
  const major = absCents / 100n;
  const minor = (absCents % 100n).toString().padStart(2, "0");
  return `${isNegative ? "-" : ""}${major.toString()}.${minor}`;
}

/**
 * Converts exact integer `Cents` into a clean 2-decimal-place JSON number.
 *
 * @param cents - Exact integer cents.
 * @returns JSON-serializable number with at most 2 decimal places (normalizes `-0` to `0`).
 */
export function centsToAmount(cents: Cents): number {
  if (cents === 0n) {
    return 0;
  }
  return Number(formatCents(cents));
}

/**
 * Sums an array of exact `Cents` values.
 *
 * @param values - Sequence of cent amounts.
 * @returns Exact integer cent sum.
 */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0n;
  for (const value of values) {
    total += value;
  }
  return total;
}

/**
 * Returns the smaller of two exact `Cents` values.
 *
 * @param a - First cent value.
 * @param b - Second cent value.
 * @returns `min(a, b)`.
 */
export function minCents(a: Cents, b: Cents): Cents {
  return a <= b ? a : b;
}

/**
 * Returns the larger of two exact `Cents` values.
 *
 * @param a - First cent value.
 * @param b - Second cent value.
 * @returns `max(a, b)`.
 */
export function maxCents(a: Cents, b: Cents): Cents {
  return a >= b ? a : b;
}
