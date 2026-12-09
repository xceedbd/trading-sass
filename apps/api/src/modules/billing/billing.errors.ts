import { AppError } from '@app/core';

export class PaymentsUnavailableError extends AppError {
  constructor() {
    super('Payments are not available yet. Please try again later.', 503, {
      code: 'PAYMENTS_UNAVAILABLE',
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
