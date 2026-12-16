/**
 * Strict ISO-8601 calendar date (`YYYY-MM-DD`) validation and inclusive range
 * helpers without JavaScript `Date` timezone pitfalls.
 */

import { err, ok, type ServiceResult } from "../domain/errors.js";
import type { BillingPeriod, IsoDate } from "../domain/types.js";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Checks whether a value is a valid calendar date string in `YYYY-MM-DD` format.
 * Rejects malformed strings and non-existent calendar dates (e.g., `"2026-02-30"`).
 *
 * @param value - Candidate date value.
 * @returns `true` if `value` is a real Gregorian calendar date in `YYYY-MM-DD` format.
 */
export function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") {
    return false;
  }
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  if (month < 1 || month > 12) {
    return false;
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    return false;
  }
  return true;
}

/**
 * Validates an inclusive billing date range (`start_date <= end_date`) per
 * `BillingPeriod.start_date` and `BillingPeriod.end_date` in `data-model.md`.
 *
 * @param startDate - Inclusive range start (`YYYY-MM-DD`).
 * @param endDate - Inclusive range end (`YYYY-MM-DD`).
 * @returns Validated `BillingPeriod` or structured `INVALID_DATE` / `INVALID_DATE_RANGE` error.
 */
export function validateDateRange(
  startDate: unknown,
  endDate: unknown
): ServiceResult<BillingPeriod> {
  if (!isValidIsoDate(startDate)) {
    return err("INVALID_DATE", `Invalid start_date: "${String(startDate)}"`, {
      field: "start_date",
      value: startDate
    });
  }
  if (!isValidIsoDate(endDate)) {
    return err("INVALID_DATE", `Invalid end_date: "${String(endDate)}"`, {
      field: "end_date",
      value: endDate
    });
  }
  if (startDate > endDate) {
    return err(
      "INVALID_DATE_RANGE",
      `start_date (${startDate}) must be on or before end_date (${endDate}).`,
      { start_date: startDate, end_date: endDate }
    );
  }
  return ok({ start_date: startDate, end_date: endDate });
}

/**
 * Returns `true` when `date` falls within `[range.start_date, range.end_date]` inclusive.
 * Assumes all dates are validated `YYYY-MM-DD` strings.
 *
 * @param date - Date to test.
 * @param range - Inclusive billing period.
 * @returns `true` if `range.start_date <= date <= range.end_date`.
 */
export function isDateInRange(date: IsoDate, range: BillingPeriod): boolean {
  return date >= range.start_date && date <= range.end_date;
}
