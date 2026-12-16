/**
 * Transport-agnostic error codes and `ServiceResult<T>` envelope helpers.
 *
 * Domain services return structured results instead of throwing untyped
 * exceptions so a future host platform or public API can map error codes
 * cleanly to transport statuses.
 */

/** Machine-readable error codes returned by invoicing engine services. */
export type EngineErrorCode =
  | "INVALID_INPUT"
  | "INVALID_DATE"
  | "INVALID_DATE_RANGE"
  | "PROJECT_NOT_FOUND"
  | "CLIENT_NOT_FOUND"
  | "EMPLOYEE_NOT_FOUND"
  | "DRAFT_NOT_FOUND"
  | "INVOICE_NOT_DRAFT"
  | "INVALID_WORKSPACE_DATA"
  | "INVOICE_NOT_FOUND"
  | "ACCOUNTING_PERIOD_CLOSED"
  | "ACCOUNTING_PERIOD_NOT_FOUND"
  | "ACCOUNT_NOT_FOUND"
  | "EMPTY_DRAFT"
  | "JOURNAL_ENTRY_CONFLICT";

/** Structured error object returned inside a failed `ServiceResult`. */
export interface EngineError {
  code: EngineErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

/** Discriminated JSON-serializable result returned by all engine service methods. */
export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: EngineError };

/**
 * Wraps a successful service payload in a `ServiceResult<T>`.
 *
 * @param data - Successful JSON-serializable payload.
 * @returns Success envelope `{ ok: true, data }`.
 */
export function ok<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

/**
 * Constructs a failed `ServiceResult<never>` with a typed machine-readable code.
 *
 * @param code - Canonical `EngineErrorCode`.
 * @param message - Human-readable error explanation.
 * @param details - Optional structured context for diagnostics.
 * @returns Error envelope `{ ok: false, error }`.
 */
export function err(
  code: EngineErrorCode,
  message: string,
  details?: Record<string, unknown>
): ServiceResult<never> {
  return {
    ok: false,
    error: details !== undefined ? { code, message, details } : { code, message }
  };
}
