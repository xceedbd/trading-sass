import 'reflect-metadata';
import { LoggerFactory } from '@app/core';
import type { AppSetting } from '@app/database';
import { describe, expect, it } from 'vitest';
import type { SettingsRepository } from '../settings.repository.js';
import { SETTING_DEFAULTS, SettingsService } from '../settings.service.js';

const withValue = (value: unknown) =>
  new SettingsService(LoggerFactory.silent(), {
    find: () => Promise.resolve(value === undefined ? null : ({ key: 'k', value } as AppSetting)),
  } as unknown as SettingsRepository);

describe('SettingsService', () => {
  it('reads a valid stored value', async () => {
    await expect(withValue(['DE', 'FR']).blockedCountries()).resolves.toEqual(['DE', 'FR']);
  });

  it('falls back to defaults when missing or malformed', async () => {
    await expect(withValue(undefined).blockedCountries()).resolves.toEqual(['US']);
    await expect(withValue('not-a-list').blockedCountries()).resolves.toEqual(['US']);
    await expect(withValue({ TERMS_OF_SERVICE: 1 }).legalVersions()).resolves.toEqual(
      SETTING_DEFAULTS.LEGAL_VERSIONS,
    );
  });
});
