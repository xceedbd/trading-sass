import { BrokerNotReadyError, type IBrokerGateway } from '@app/broker-gateway';
import { inject, injectable, NotFoundError, TOKENS } from '@app/core';
import type { BrokerAccount } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { ApiConfig } from '../../config/api-env.js';
import type { BrokerBox } from '../broker-accounts/index.js';
import { BrokerUnavailableError } from '../broker-accounts/broker-accounts.errors.js';
import { LiveTradingDisabledError, ReadOnlyAccountError } from './trades.errors.js';
import { TradesRepository, type SymbolWithMap } from './trades.repository.js';

export interface TradableAccount {
  account: BrokerAccount;
  providerAccountId: string;
  gateway: IBrokerGateway;
}

/**
 * Checks shared by the ticket preview and order placement: the customer's own
 * connected account with trading access, a configured gateway, and no
 * real-money account while ALLOW_LIVE_TRADING is off (CLAUDE.md §7).
 */
@injectable()
export class TradeAccounts {
  private readonly allowLive: boolean;

  constructor(
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(API_TOKENS.Broker) private readonly broker: BrokerBox,
    private readonly repo: TradesRepository,
  ) {
    this.allowLive = config.get('ALLOW_LIVE_TRADING');
  }

  async tradable(userId: string, accountId: string): Promise<TradableAccount> {
    const account = await this.repo.account(userId, accountId);
    if (account === null) throw new NotFoundError('Broker account');
    if (account.accessType !== 'TRADING') throw new ReadOnlyAccountError();
    if (!account.isDemo && !this.allowLive) throw new LiveTradingDisabledError();
    if (account.status !== 'CONNECTED' || account.providerAccountId === null) {
      throw new BrokerNotReadyError('This broker account is not connected right now.');
    }
    const gateway = this.broker.gateway;
    if (gateway === null) throw new BrokerUnavailableError();
    return { account, providerAccountId: account.providerAccountId, gateway };
  }

  /** The symbol and its name on the account's server (mapping, else our own name). */
  async symbol(
    symbolId: string,
    server: string,
  ): Promise<{ row: SymbolWithMap; brokerSymbol: string }> {
    const row = await this.repo.symbol(symbolId, server);
    if (row === null) throw new NotFoundError('Symbol');
    return { row, brokerSymbol: row.maps[0]?.brokerSymbol ?? row.name };
  }
}
