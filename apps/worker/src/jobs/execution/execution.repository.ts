import { AUTO_TRADING_STATUSES } from '@app/billing';
import type { BrokerAccount, PrismaClient, Signal } from '@app/database';

export type SignalToExecute = Signal & { symbol: { name: string } };

/** Reads for auto trading; trade rows are written by `TradeStore` (@app/trading). */
export class ExecutionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Accounts of these users that trade automatically right now. */
  autoAccountsFor(userIds: readonly string[]): Promise<{ id: string }[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return this.prisma.brokerAccount.findMany({
      where: {
        userId: { in: [...userIds] },
        autoTradeEnabled: true,
        accessType: 'TRADING',
        status: 'CONNECTED',
        deletedAt: null,
        isDataFeed: false,
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  account(id: string): Promise<BrokerAccount | null> {
    return this.prisma.brokerAccount.findUnique({ where: { id } });
  }

  signal(id: string): Promise<SignalToExecute | null> {
    return this.prisma.signal.findUnique({
      where: { id },
      include: { symbol: { select: { name: true } } },
    });
  }

  /** The symbol's name on a broker server (mapping, else our own name). */
  async brokerSymbol(symbolId: string, server: string, fallback: string): Promise<string> {
    const map = await this.prisma.symbolMap.findUnique({
      where: { symbolId_brokerServer: { symbolId, brokerServer: server } },
      select: { brokerSymbol: true },
    });
    return map?.brokerSymbol ?? fallback;
  }

  /** The current subscription is TRIAL/ACTIVE and its plan includes auto trading. */
  async canAutoTrade(userId: string): Promise<boolean> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true, plan: { select: { allowAutoTrading: true } } },
    });
    return sub !== null && AUTO_TRADING_STATUSES.includes(sub.status) && sub.plan.allowAutoTrading;
  }
}
