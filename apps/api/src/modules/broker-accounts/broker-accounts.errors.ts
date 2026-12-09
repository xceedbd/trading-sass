import { AppError, ConflictError } from '@app/core';
import { ERROR_CODES } from '@app/shared';

/** METAAPI_TOKEN is not configured. */
export class BrokerUnavailableError extends AppError {
  constructor() {
    super('Broker connections are not available yet. Please try again later.', 503, {
      code: 'BROKER_UNAVAILABLE',
    });
  }
}

export class BrokerAccountLimitError extends AppError {
  constructor(max: number) {
    super(`Your plan allows ${String(max)} broker account${max === 1 ? '' : 's'}.`, 422, {
      code: 'BROKER_ACCOUNT_LIMIT',
      details: { max },
    });
  }
}

export class BrokerAccountExistsError extends ConflictError {
  constructor() {
    super('This account is already connected');
  }
}

export class TwoFactorSetupRequiredError extends AppError {
  constructor() {
    super('Turn on two-factor authentication before enabling auto trading.', 403, {
      code: ERROR_CODES.TWO_FACTOR_SETUP_REQUIRED,
    });
  }
}

/** 400, not 401: the session is fine, only the code is wrong. */
export class InvalidTwoFactorCodeError extends AppError {
  constructor() {
    super('That two-factor code is not valid. Enter a new code.', 400, {
      code: ERROR_CODES.INVALID_TWO_FACTOR_CODE,
    });
  }
}

export class AutoTradingNotInPlanError extends AppError {
  constructor() {
    super('Auto trading needs an active plan that includes it.', 402, {
      code: 'AUTO_TRADING_NOT_IN_PLAN',
    });
  }
}
