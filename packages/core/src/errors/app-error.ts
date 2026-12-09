export interface AppErrorOptions {
  /** Machine-readable code, e.g. `NOT_FOUND`. */
  code?: string;
  /** Extra data safe to return to clients (validation issues, ids). */
  details?: unknown;
  /** Underlying error, kept for logs only. */
  cause?: unknown;
  /** Whether `message` may be shown to clients. Defaults to `statusCode < 500`. */
  expose?: boolean;
}

/** Base class for every error the application throws on purpose (CLAUDE.md §4.6). */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;
  readonly expose: boolean;

  constructor(message: string, statusCode = 500, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = options.code ?? 'INTERNAL_ERROR';
    this.details = options.details;
    this.expose = options.expose ?? statusCode < 500;
  }

  static isAppError(value: unknown): value is AppError {
    return value instanceof AppError;
  }
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', issues: ValidationIssue[] = []) {
    super(message, 400, { code: 'VALIDATION_ERROR', details: { issues } });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 401, { code: 'UNAUTHORIZED' });
  }
}

export class PaymentRequiredError extends AppError {
  constructor(message = 'An active subscription is required') {
    super(message, 402, { code: 'PAYMENT_REQUIRED' });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to do this') {
    super(message, 403, { code: 'FORBIDDEN' });
  }
}

export class NotFoundError extends AppError {
  constructor(entity = 'Resource', id?: string) {
    super(id === undefined ? `${entity} not found` : `${entity} ${id} not found`, 404, {
      code: 'NOT_FOUND',
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', details?: unknown) {
    super(message, 409, { code: 'CONFLICT', details });
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests') {
    super(message, 429, { code: 'RATE_LIMITED' });
  }
}

/** A call to an external service (broker, payments, Telegram, LLM) failed. */
export class ExternalServiceError extends AppError {
  readonly service: string;
  readonly upstreamStatus: number | undefined;

  constructor(service: string, message: string, upstreamStatus?: number, cause?: unknown) {
    super(`${service}: ${message}`, 502, { code: 'EXTERNAL_SERVICE_ERROR', cause, expose: false });
    this.service = service;
    this.upstreamStatus = upstreamStatus;
  }
}

/** Invalid configuration detected at boot. */
export class ConfigError extends AppError {
  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message, 500, { code: 'CONFIG_ERROR', details: { issues }, expose: false });
  }
}

/** A webhook whose signature is missing or doesn't match (never processed). */
export class InvalidSignatureError extends AppError {
  constructor(service: string) {
    super(`${service}: invalid webhook signature`, 401, { code: 'INVALID_SIGNATURE' });
  }
}
