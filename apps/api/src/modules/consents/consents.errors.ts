import { AppError } from '@app/core';
import { ERROR_CODES, type RequiredLegalDoc } from '@app/shared';

export class ConsentOutdatedError extends AppError {
  constructor(type: RequiredLegalDoc, currentVersion: string) {
    super(`This version is not current. Please review version ${currentVersion}.`, 409, {
      code: ERROR_CODES.CONSENT_OUTDATED,
      details: { type, currentVersion },
    });
  }
}

export class CountryBlockedError extends AppError {
  constructor() {
    super('Subscriptions are not available in your country', 403, {
      code: ERROR_CODES.COUNTRY_BLOCKED,
    });
  }
}

export class ConsentRequiredError extends AppError {
  constructor(missing: RequiredLegalDoc[]) {
    super('Please accept the current legal documents first', 403, {
      code: ERROR_CODES.CONSENT_REQUIRED,
      details: { missing },
    });
  }
}
