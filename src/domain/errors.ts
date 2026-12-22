export type DomainErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VALIDATION_ERROR"
  | "INVALID_CITY"
  | "UNRECOGNIZED_ALLERGEN"
  | "RESTAURANT_CLOSED"
  | "OUTSIDE_OPEN_HOURS"
  | "DIET_VIOLATION"
  | "ALLERGEN_CONFLICT"
  | "DIFFERENT_RESTAURANT"
  | "INVALID_QUANTITY"
  | "EMPTY_CART"
  | "CONFIRMATION_NOT_FOUND"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CONFIRMATION_MISMATCH"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "BUDGET_EXCEEDED"
  | "CANNOT_CANCEL_ORDER";

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
}
