import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import type { EligibilityReason, SubscriptionEligibility } from '@app/shared';
import { UserRepository } from '../auth/repositories/user.repository.js';
import { SettingsService } from '../settings/index.js';
import { ConsentRequiredError, CountryBlockedError } from './consents.errors.js';
import { ConsentsService } from './consents.service.js';

/**
 * Who may buy a plan (FR-4): a country that isn't blocked and every current
 * legal document accepted. Billing (F-015) calls `assertCanSubscribe`.
 */
@injectable()
export class EligibilityService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly users: UserRepository,
    private readonly settings: SettingsService,
    private readonly consents: ConsentsService,
  ) {
    super(logger);
  }

  async check(userId: string): Promise<SubscriptionEligibility> {
    const [user, blocked, missingConsents] = await Promise.all([
      this.users.findByIdOrThrow(userId),
      this.settings.blockedCountries(),
      this.consents.missing(userId),
    ]);
    const reasons: EligibilityReason[] = [];
    if (user.country === null) reasons.push('COUNTRY_MISSING');
    else if (blocked.includes(user.country.toUpperCase())) reasons.push('COUNTRY_BLOCKED');
    if (missingConsents.length > 0) reasons.push('CONSENT_REQUIRED');
    return { canSubscribe: reasons.length === 0, reasons, missingConsents };
  }

  async assertCanSubscribe(userId: string): Promise<void> {
    const result = await this.check(userId);
    if (result.reasons.includes('COUNTRY_BLOCKED') || result.reasons.includes('COUNTRY_MISSING')) {
      throw new CountryBlockedError();
    }
    if (result.missingConsents.length > 0) throw new ConsentRequiredError(result.missingConsents);
  }
}
