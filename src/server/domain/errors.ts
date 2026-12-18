export class DomainError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) {
    super('VALIDATION_ERROR', message, 400);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string) {
    super('NOT_FOUND', message, 404);
  }
}

export class OptimisticConcurrencyError extends DomainError {
  constructor(entity: string, expectedVersion: number) {
    super(
      'OPTIMISTIC_CONCURRENCY_CONFLICT',
      `OCC version conflict on ${entity}: expected version ${expectedVersion} no longer matches stored state.`,
      409,
    );
  }
}

export class IdempotencyConflictError extends DomainError {
  constructor(scope: string, key: string) {
    super(
      'IDEMPOTENCY_CONFLICT',
      `Duplicate operation rejected for scope=${scope}, idempotencyKey=${key}.`,
      409,
    );
  }
}

export class UpgradePriceRuleError extends DomainError {
  constructor(upgradedItemPrice: number, degradedTradeInValue: number) {
    super(
      'UPGRADE_PRICE_RULE_VIOLATION',
      `Strict Upgrade Rule violated: upgraded item price (₹${upgradedItemPrice}) must be >= degraded trade-in credit (₹${degradedTradeInValue}).`,
      422,
    );
  }
}
