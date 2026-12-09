import { AppError } from '@app/core';
import { ERROR_CODES } from '@app/shared';

/** Wrong email or password. Same message for both, so accounts can't be probed. */
export class InvalidCredentialsError extends AppError {
  constructor() {
    super('Invalid email or password', 401, { code: ERROR_CODES.INVALID_CREDENTIALS });
  }
}

export class TwoFactorRequiredError extends AppError {
  constructor(message = 'Two-factor code required') {
    super(message, 401, { code: ERROR_CODES.TWO_FACTOR_REQUIRED });
  }
}

export class AccountDisabledError extends AppError {
  constructor() {
    super('This account is disabled. Contact support.', 403, {
      code: ERROR_CODES.ACCOUNT_DISABLED,
    });
  }
}

/** Expired, used or unknown token (refresh, email verification, password reset). */
export class InvalidTokenError extends AppError {
  constructor(message = 'This link or token is invalid or has expired', statusCode = 400) {
    super(message, statusCode, { code: ERROR_CODES.INVALID_TOKEN });
  }
}

export class EmailTakenError extends AppError {
  constructor() {
    super('An account with this email already exists', 409, { code: ERROR_CODES.EMAIL_TAKEN });
  }
}
