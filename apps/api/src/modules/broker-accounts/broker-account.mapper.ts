import type { BrokerAccountInfo, BrokerAccountStatus as ProviderStatus } from '@app/broker-gateway';
import type { BrokerAccount, Prisma } from '@app/database';
import type { BrokerAccountDto, BrokerAccountStatus } from '@app/shared';

export class BrokerAccountMapper {
  static dto(a: BrokerAccount): BrokerAccountDto {
    return {
      id: a.id,
      label: a.label,
      platform: a.platform,
      server: a.server,
      login: a.login,
      brokerName: a.brokerName,
      accessType: a.accessType,
      isDemo: a.isDemo,
      status: a.status,
      currency: a.currency,
      leverage: a.leverage,
      balance: a.balance?.toFixed(2) ?? null,
      equity: a.equity?.toFixed(2) ?? null,
      autoTradeEnabled: a.autoTradeEnabled,
      lastError: a.lastError,
      lastSyncedAt: a.lastSyncedAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    };
  }

  /** Our status from the provider's deployment state and terminal connection. */
  static status(provider: ProviderStatus): BrokerAccountStatus {
    switch (provider.state) {
      case 'DEPLOYED':
        return provider.connectionStatus === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED';
      case 'DEPLOY_FAILED':
        return 'ERROR';
      case 'UNDEPLOYED':
      case 'UNDEPLOYING':
      case 'UNDEPLOY_FAILED':
        return 'DISCONNECTED';
      default:
        return 'DEPLOYING';
    }
  }

  /**
   * Fields learned from the terminal. Trading is allowed only with the master
   * password; an investor password gives a read-only connection (FR-12).
   */
  static fromInfo(info: BrokerAccountInfo): Prisma.BrokerAccountUncheckedUpdateInput {
    return {
      brokerName: info.broker.slice(0, 64) || null,
      currency: info.currency.slice(0, 8) || null,
      leverage: info.leverage,
      balance: info.balance,
      equity: info.equity,
      accessType: info.tradeAllowed ? 'TRADING' : 'READONLY',
      // A read-only connection can never auto-trade.
      ...(info.tradeAllowed ? {} : { autoTradeEnabled: false }),
      ...(info.type === null ? {} : { isDemo: /DEMO|CONTEST/i.test(info.type) }),
    };
  }
}
