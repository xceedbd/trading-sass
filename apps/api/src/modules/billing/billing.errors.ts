import { AppError } from '@app/core';

export class PaymentsUnavailableError extends AppError {
  constructor() {
    super('Payments are not available yet. Please try again later.', 503, {
      code: 'PAYMENTS_UNAVAILABLE',
      // A 503 is hidden by default; this message is safe and tells the customer what to do.
      expose: true,
    });
  }
}

export class PlanChangeNotSupportedError extends AppError {
  constructor() {
    super('Changing plan while subscribed is not available yet', 409, {
      code: 'PLAN_CHANGE_NOT_SUPPORTED',
    });
  }
}
