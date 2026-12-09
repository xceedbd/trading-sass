import { BrokerNotReadyError } from '@app/broker-gateway';
import { BaseService, inject, injectable, NotFoundError, TOKENS, type Logger } from '@app/core';
import type { AutoTradingUpdateDto, BrokerAccountDto } from '@app/shared';
import type { ApiConfig } from '../../config/api-env.js';
import type { ClientMeta } from '../../http/client-meta.js';
import { TwoFactorService } from '../auth/index.js';
import { ConsentsService } from '../consents/index.js';
import { LiveTradingDisabledError, ReadOnlyAccountError } from '../trades/trades.errors.js';
import { BrokerAccountMapper } from './broker-account.mapper.js';
import {
  AutoTradingNotInPlanError,
  InvalidTwoFactorCodeError,
  TwoFactorSetupRequiredError,
} from './broker-accounts.errors.js';
import { BrokerAccountsRepository } from './broker-accounts.repository.js';

/**
 * Per-account auto-trading opt-in (FR-24): turning it on needs a connected
 * account with trading access, a plan that includes auto trading, 2FA on
 * with a fresh code, and the auto-trading terms accepted (recorded as a
 * consent). Turning it off needs nothing. Both are audited. What gets traded
 * (styles, risk) comes from the risk settings.
 */
@injectable()
export class AutoTradingService extends BaseService {
  private readonly allowLive: boolean;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Config) config: ApiConfig,
    private readonly repo: BrokerAccountsRepository,
    private readonly twoFactor: TwoFactorService,
    private readonly consents: ConsentsService,
  ) {
    super(logger);
    this.allowLive = config.get('ALLOW_LIVE_TRADING');
  }

  async update(
    userId: string,
    accountId: string,
    dto: AutoTradingUpdateDto,
    meta: ClientMeta,
  ): Promise<BrokerAccountDto> {
    const account = await this.repo.findOwned(userId, accountId);
    if (account === null) throw new NotFoundError('Broker account');

    if (dto.enabled) {
      if (account.accessType !== 'TRADING') throw new ReadOnlyAccountError();
      if (account.status !== 'CONNECTED') {
        throw new BrokerNotReadyError('Connect this account before turning on auto trading.');
      }
      if (!account.isDemo && !this.allowLive) throw new LiveTradingDisabledError();
      if (!(await this.repo.planAllowsAutoTrading(userId))) throw new AutoTradingNotInPlanError();
      const check = await this.twoFactor.confirm(userId, dto.code);
      if (check === 'NOT_ENABLED') throw new TwoFactorSetupRequiredError();
      if (check === 'INVALID') throw new InvalidTwoFactorCodeError();
      await this.consents.acceptAutoTrading(userId, meta);
    }

    const updated = await this.repo.setAutoTrade(account.id, dto.enabled);
    await this.repo.audit({
      actorId: userId,
      action: dto.enabled ? 'AUTO_TRADE_ON' : 'AUTO_TRADE_OFF',
      entityId: account.id,
      ip: meta.ip,
    });
    this.logger.info({ userId, accountId, enabled: dto.enabled }, 'auto trading changed');
    return BrokerAccountMapper.dto(updated);
  }
}
