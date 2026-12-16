import { describe, expect, it } from "vitest";
import {
  addDecimal,
  amountToCents,
  centsToAmount,
  centsToDecimal,
  divDecimalByPowerOf10,
  formatCents,
  maxCents,
  minCents,
  mulDecimal,
  parseDecimal,
  roundHalfUpToCents,
  roundPercentOfAmount,
  subDecimal,
  sumCents
} from "../../src/lib/money.js";

describe("money exact BigInt arithmetic", () => {
  describe("parseDecimal", () => {
    it("parses integers, decimals, negatives, leading dots, and scientific notation", () => {
      expect(parseDecimal(125)).toEqual({ coef: 125n, scale: 0 });
      expect(parseDecimal("8.25")).toEqual({ coef: 825n, scale: 2 });
      expect(parseDecimal("-612.50")).toEqual({ coef: -61250n, scale: 2 });
      expect(parseDecimal(".5")).toEqual({ coef: 5n, scale: 1 });
      expect(parseDecimal("1.5e2")).toEqual({ coef: 150n, scale: 0 });
      expect(parseDecimal("1.5e-2")).toEqual({ coef: 15n, scale: 3 });
      expect(parseDecimal(-0)).toEqual({ coef: 0n, scale: 0 });
    });

    it("throws RangeError on non-finite or malformed values", () => {
      expect(() => parseDecimal(Number.NaN)).toThrow(RangeError);
      expect(() => parseDecimal(Number.POSITIVE_INFINITY)).toThrow(RangeError);
      expect(() => parseDecimal("abc")).toThrow(RangeError);
      expect(() => parseDecimal("")).toThrow(RangeError);
    });
  });

  describe("centsToDecimal, addDecimal, subDecimal, mulDecimal, divDecimalByPowerOf10", () => {
    it("eliminates classic IEEE 754 floating-point drift (0.1 + 0.2 === 0.30)", () => {
      const sum = addDecimal(parseDecimal(0.1), parseDecimal(0.2));
      expect(roundHalfUpToCents(sum)).toBe(30n);
      expect(centsToAmount(roundHalfUpToCents(sum))).toBe(0.3);
    });

    it("handles mixed scales in addDecimal and subDecimal", () => {
      const a = centsToDecimal(10050n); // 100.50
      const b = parseDecimal("0.005"); // 0.005
      expect(addDecimal(a, b)).toEqual({ coef: 100505n, scale: 3 });
      expect(subDecimal(a, b)).toEqual({ coef: 100495n, scale: 3 });
      expect(addDecimal(parseDecimal(2), parseDecimal("0.25"))).toEqual({
        coef: 225n,
        scale: 2
      });
    });

    it("computes exact multiplication and division by powers of 10", () => {
      // 255.20 * 8.25 / 100 = 21.054 -> rounds to 21.05
      const taxExact = divDecimalByPowerOf10(
        mulDecimal(centsToDecimal(25520n), parseDecimal(8.25)),
        2
      );
      expect(taxExact).toEqual({ coef: 21054000n, scale: 6 });
      expect(roundHalfUpToCents(taxExact)).toBe(2105n);
    });

    it("throws on invalid power in divDecimalByPowerOf10", () => {
      expect(() => divDecimalByPowerOf10(parseDecimal(10), -1)).toThrow(RangeError);
      expect(() => divDecimalByPowerOf10(parseDecimal(10), 1.5)).toThrow(RangeError);
    });
  });

  describe("roundHalfUpToCents", () => {
    it("rounds half-away-from-zero symmetrically for positive and negative values", () => {
      expect(roundHalfUpToCents(parseDecimal("2.475"))).toBe(248n);
      expect(roundHalfUpToCents(parseDecimal("-2.475"))).toBe(-248n);
      expect(roundHalfUpToCents(parseDecimal("2.474999"))).toBe(247n);
      expect(roundHalfUpToCents(parseDecimal("-2.474999"))).toBe(-247n);
      expect(roundHalfUpToCents(parseDecimal("4.5375"))).toBe(454n);
      expect(roundHalfUpToCents(parseDecimal("49.99995"))).toBe(5000n);
      expect(roundHalfUpToCents(parseDecimal("0.005"))).toBe(1n);
      expect(roundHalfUpToCents(parseDecimal("-0.005"))).toBe(-1n);
      expect(roundHalfUpToCents(parseDecimal("10"))).toBe(1000n);
      expect(roundHalfUpToCents(parseDecimal("10.5"))).toBe(1050n);
    });
  });

  describe("roundPercentOfAmount", () => {
    it("rounds amount × percent / 100 half-up to integer cents", () => {
      expect(roundPercentOfAmount(50000, 60)).toBe(3000000n);
      expect(roundPercentOfAmount(50000, 55)).toBe(2750000n);
      expect(roundPercentOfAmount(1, 12.5)).toBe(13n);
      expect(roundPercentOfAmount(0, 60)).toBe(0n);
      expect(roundPercentOfAmount(50000, 0)).toBe(0n);
    });
  });

  describe("amountToCents, formatCents, centsToAmount", () => {
    it("round-trips positive, negative, and zero cent values cleanly", () => {
      expect(amountToCents(376.25)).toBe(37625n);
      expect(amountToCents("-2500.00")).toBe(-250000n);
      expect(formatCents(37625n)).toBe("376.25");
      expect(formatCents(-61250n)).toBe("-612.50");
      expect(formatCents(5n)).toBe("0.05");
      expect(formatCents(-5n)).toBe("-0.05");
      expect(formatCents(0n)).toBe("0.00");
      expect(centsToAmount(0n)).toBe(0);
      expect(centsToAmount(-61250n)).toBe(-612.5);
      expect(centsToAmount(2105n)).toBe(21.05);
    });
  });

  describe("sumCents, minCents, maxCents", () => {
    it("computes exact cent aggregates and bounds", () => {
      expect(sumCents([4400n, 7920n, 13200n])).toBe(25520n);
      expect(sumCents([])).toBe(0n);
      expect(minCents(50000n, 87625n)).toBe(50000n);
      expect(minCents(87625n, 50000n)).toBe(50000n);
      expect(maxCents(0n, -250000n)).toBe(0n);
      expect(maxCents(60000n, 0n)).toBe(60000n);
    });
  });
});
