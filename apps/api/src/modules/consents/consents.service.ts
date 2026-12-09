import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import {
  REQUIRED_LEGAL_DOCS,
  type AcceptConsentDto,
  type ConsentStatus,
  type RequiredLegalDoc,
} from '@app/shared';
import type { ClientMeta } from '../../http/client-meta.js';
import type { NewConsent } from '../auth/repositories/user.repository.js';
import { SettingsService } from '../settings/index.js';
import { ConsentRepository } from './consent.repository.js';
import { ConsentOutdatedError } from './consents.errors.js';

/** Versioned legal consents: which versions are current, who accepted what. */
@injectable()
export class ConsentsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly consents: ConsentRepository,
    private readonly settings: SettingsService,
  ) {
    super(logger);
  }

  /** Current version of each document a customer signs. */
  async currentVersions(): Promise<Record<RequiredLegalDoc, string>> {
    const v = await this.settings.legalVersions();
    return {
      TERMS_OF_SERVICE: v.TERMS_OF_SERVICE,
      RISK_DISCLOSURE: v.RISK_DISCLOSURE,
      PRIVACY_POLICY: v.PRIVACY_POLICY,
    };
  }

  /** Consent rows for sign-up: every required document, current version. */
  async signUpConsents(meta: ClientMeta): Promise<NewConsent[]> {
    const versions = await this.currentVersions();
    return REQUIRED_LEGAL_DOCS.map((type) => ({ type, version: versions[type], ...meta }));
  }

  async status(userId: string): Promise<ConsentStatus[]> {
    const [versions, latest] = await Promise.all([
      this.currentVersions(),
      this.consents.latestByType(userId, REQUIRED_LEGAL_DOCS),
    ]);
    return REQUIRED_LEGAL_DOCS.map((type) => {
      const row = latest.get(type);
      return {
        type,
        currentVersion: versions[type],
        acceptedVersion: row?.version ?? null,
        acceptedAt: row?.createdAt.toISOString() ?? null,
        upToDate: row?.version === versions[type],
      };
    });
  }

  /** Documents whose current version the user hasn't accepted. */
  async missing(userId: string): Promise<RequiredLegalDoc[]> {
    return (await this.status(userId)).filter((s) => !s.upToDate).map((s) => s.type);
  }

  /** Records acceptance of the current auto-trading terms (FR-24, separate from sign-up). */
  async acceptAutoTrading(userId: string, meta: ClientMeta): Promise<void> {
    const version = (await this.settings.legalVersions()).AUTO_TRADING;
    await this.consents.create({ userId, type: 'AUTO_TRADING', version, ...meta });
    this.logger.info({ userId, version }, 'auto-trading consent recorded');
  }

  /** Records acceptance of the current version (a stale version is refused). */
  async accept(userId: string, dto: AcceptConsentDto, meta: ClientMeta): Promise<ConsentStatus[]> {
    const current = (await this.currentVersions())[dto.type];
    if (dto.version !== current) throw new ConsentOutdatedError(dto.type, current);
    await this.consents.create({ userId, type: dto.type, version: dto.version, ...meta });
    this.logger.info({ userId, type: dto.type, version: dto.version }, 'consent recorded');
    return this.status(userId);
  }
}
