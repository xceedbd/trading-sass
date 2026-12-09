import { AppError, ConflictError } from '@app/core';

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
