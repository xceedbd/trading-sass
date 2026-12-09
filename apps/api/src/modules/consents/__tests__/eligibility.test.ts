import 'reflect-metadata';
import { LoggerFactory } from '@app/core';
import type { User } from '@app/database';
import type { RequiredLegalDoc } from '@app/shared';
import { describe, expect, it } from 'vitest';
import type { UserRepository } from '../../auth/repositories/user.repository.js';
import type { SettingsService } from '../../settings/index.js';
import type { ConsentsService } from '../consents.service.js';
import { EligibilityService } from '../eligibility.service.js';

const build = (country: string | null, missing: RequiredLegalDoc[] = []) =>
  new EligibilityService(
    LoggerFactory.silent(),
    { findByIdOrThrow: () => Promise.resolve({ country } as User) } as unknown as UserRepository,
    { blockedCountries: () => Promise.resolve(['US', 'KP']) } as unknown as SettingsService,
    { missing: () => Promise.resolve(missing) } as unknown as ConsentsService,
  );

describe('EligibilityService', () => {
  it('lets an allowed country with all consents subscribe', async () => {
    await expect(build('BD').assertCanSubscribe('u')).resolves.toBeUndefined();
  });

  it('blocks listed countries and users without a country', async () => {
    await expect(build('us').assertCanSubscribe('u')).rejects.toMatchObject({
      statusCode: 403,
      code: 'COUNTRY_BLOCKED',
    });
    const result = await build(null).check('u');
    expect(result.reasons).toEqual(['COUNTRY_MISSING']);
  });

  it('requires the missing consents and says which', async () => {
    await expect(build('BD', ['PRIVACY_POLICY']).assertCanSubscribe('u')).rejects.toMatchObject({
      code: 'CONSENT_REQUIRED',
      details: { missing: ['PRIVACY_POLICY'] },
    });
  });
});
