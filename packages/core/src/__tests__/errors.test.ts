import { describe, expect, it } from 'vitest';
import {
  AppError,
  ConflictError,
  ExternalServiceError,
  ForbiddenError,
  NotFoundError,
  PaymentRequiredError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../errors/index.js';

describe('AppError family', () => {
  it.each<[AppError, number, string]>([
    [new ValidationError(), 400, 'VALIDATION_ERROR'],
    [new UnauthorizedError(), 401, 'UNAUTHORIZED'],
    [new PaymentRequiredError(), 402, 'PAYMENT_REQUIRED'],
    [new ForbiddenError(), 403, 'FORBIDDEN'],
    [new NotFoundError('Signal', 'abc'), 404, 'NOT_FOUND'],
    [new ConflictError(), 409, 'CONFLICT'],
    [new RateLimitError(), 429, 'RATE_LIMITED'],
    [new ExternalServiceError('MetaApi', 'down', 503), 502, 'EXTERNAL_SERVICE_ERROR'],
  ])('%s has status %i and code %s', (error, status, code) => {
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(status);
    expect(error.code).toBe(code);
  });

  it('exposes client errors but hides server errors', () => {
    expect(new NotFoundError('User').expose).toBe(true);
    expect(new AppError('boom').expose).toBe(false);
    expect(new ExternalServiceError('X', 'y').expose).toBe(false);
  });

  it('keeps name, message, cause and details', () => {
    const cause = new Error('root');
    const error = new AppError('wrapped', 500, { cause, details: { a: 1 } });
    expect(error.name).toBe('AppError');
    expect(new NotFoundError('Signal', 'x1').message).toBe('Signal x1 not found');
    expect(error.cause).toBe(cause);
    expect(error.details).toEqual({ a: 1 });
    expect(AppError.isAppError(error)).toBe(true);
    expect(AppError.isAppError(new Error('x'))).toBe(false);
  });

  it('carries validation issues', () => {
    const error = new ValidationError('bad', [{ path: 'email', message: 'Invalid email' }]);
    expect(error.details).toEqual({ issues: [{ path: 'email', message: 'Invalid email' }] });
  });
});
