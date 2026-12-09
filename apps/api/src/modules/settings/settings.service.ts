import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import type { RequiredLegalDoc } from '@app/shared';
import { z } from 'zod';
import { SettingsRepository } from './settings.repository.js';

const countryList = z.array(z.string().regex(/^[A-Z]{2}$/));
const legalVersions = z.object({
  TERMS_OF_SERVICE: z.string().min(1),
  RISK_DISCLOSURE: z.string().min(1),
  PRIVACY_POLICY: z.string().min(1),
  AUTO_TRADING: z.string().min(1),
});
export type LegalVersions = z.output<typeof legalVersions>;

/** Used when a setting is missing (fresh DB without seed). Same as the seed. */
export const SETTING_DEFAULTS = {
  BLOCKED_COUNTRIES: ['US'] as string[],
  LEGAL_VERSIONS: {
    TERMS_OF_SERVICE: '0.1',
    RISK_DISCLOSURE: '0.1',
    PRIVACY_POLICY: '0.1',
    AUTO_TRADING: '0.1',
  } satisfies LegalVersions & Record<RequiredLegalDoc, string>,
};

/**
 * Typed access to admin-editable settings (`app_settings`). A malformed value
 * is logged and the default used, so a bad edit can't take the API down.
 */
@injectable()
export class SettingsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly settings: SettingsRepository,
  ) {
    super(logger);
  }

  async blockedCountries(): Promise<string[]> {
    return this.read('BLOCKED_COUNTRIES', countryList, SETTING_DEFAULTS.BLOCKED_COUNTRIES);
  }

  async legalVersions(): Promise<LegalVersions> {
    return this.read('LEGAL_VERSIONS', legalVersions, SETTING_DEFAULTS.LEGAL_VERSIONS);
  }

  private async read<S extends z.ZodType>(
    key: string,
    schema: S,
    fallback: z.output<S>,
  ): Promise<z.output<S>> {
    const row = await this.settings.find(key);
    if (row === null) return fallback;
    const parsed = schema.safeParse(row.value);
    if (parsed.success) return parsed.data;
    this.logger.error({ key, issues: parsed.error.issues }, 'invalid app setting, using default');
    return fallback;
  }
}
