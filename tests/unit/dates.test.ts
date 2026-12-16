import { describe, expect, it } from "vitest";
import { isDateInRange, isValidIsoDate, validateDateRange } from "../../src/lib/dates.js";

describe("ISO date helpers", () => {
  describe("isValidIsoDate", () => {
    it("accepts real YYYY-MM-DD calendar dates including leap days", () => {
      expect(isValidIsoDate("2026-04-01")).toBe(true);
      expect(isValidIsoDate("2024-02-29")).toBe(true);
      expect(isValidIsoDate("2000-02-29")).toBe(true);
      expect(isValidIsoDate("2026-12-31")).toBe(true);
    });

    it("rejects non-existent calendar dates, malformed formats, and non-strings", () => {
      expect(isValidIsoDate("2026-02-29")).toBe(false);
      expect(isValidIsoDate("1900-02-29")).toBe(false);
      expect(isValidIsoDate("2026-02-30")).toBe(false);
      expect(isValidIsoDate("2026-04-31")).toBe(false);
      expect(isValidIsoDate("2026-13-01")).toBe(false);
      expect(isValidIsoDate("2026-00-10")).toBe(false);
      expect(isValidIsoDate("2026-4-1")).toBe(false);
      expect(isValidIsoDate("2026-04-01T00:00:00Z")).toBe(false);
      expect(isValidIsoDate(20260401)).toBe(false);
      expect(isValidIsoDate(null)).toBe(false);
    });
  });

  describe("validateDateRange", () => {
    it("accepts valid inclusive ranges including single-day periods", () => {
      expect(validateDateRange("2026-04-01", "2026-04-14")).toEqual({
        ok: true,
        data: { start_date: "2026-04-01", end_date: "2026-04-14" }
      });
      expect(validateDateRange("2026-04-14", "2026-04-14")).toEqual({
        ok: true,
        data: { start_date: "2026-04-14", end_date: "2026-04-14" }
      });
    });

    it("returns INVALID_DATE for bad start or end dates", () => {
      const badStart = validateDateRange("2026-02-30", "2026-04-14");
      expect(badStart.ok).toBe(false);
      if (!badStart.ok) {
        expect(badStart.error.code).toBe("INVALID_DATE");
      }

      const badEnd = validateDateRange("2026-04-01", "not-a-date");
      expect(badEnd.ok).toBe(false);
      if (!badEnd.ok) {
        expect(badEnd.error.code).toBe("INVALID_DATE");
      }
    });

    it("returns INVALID_DATE_RANGE when start_date > end_date", () => {
      const reversed = validateDateRange("2026-04-15", "2026-04-14");
      expect(reversed.ok).toBe(false);
      if (!reversed.ok) {
        expect(reversed.error.code).toBe("INVALID_DATE_RANGE");
      }
    });
  });

  describe("isDateInRange", () => {
    const range = { start_date: "2026-04-01", end_date: "2026-04-14" };

    it("evaluates inclusive start and end boundaries accurately", () => {
      expect(isDateInRange("2026-03-31", range)).toBe(false);
      expect(isDateInRange("2026-04-01", range)).toBe(true);
      expect(isDateInRange("2026-04-08", range)).toBe(true);
      expect(isDateInRange("2026-04-14", range)).toBe(true);
      expect(isDateInRange("2026-04-15", range)).toBe(false);
    });
  });
});
