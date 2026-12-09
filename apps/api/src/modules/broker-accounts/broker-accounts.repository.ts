import { AUTO_TRADING_STATUSES, ENTITLED_STATUSES } from '@app/billing';
import { BaseRepository, inject, injectable } from '@app/core';
import type { BrokerAccount, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

/** Broker account rows. There is no password column: it never reaches the database. */
@injectable()
export class BrokerAccountsRepository extends BaseRepository<
  BrokerAccount,
  Prisma.BrokerAccountWhereInput,
  Prisma.BrokerAccountUncheckedCreateInput,
  Prisma.BrokerAccountUncheckedUpdateInput,
  Prisma.BrokerAccountOrderByWithRelationInput
> {
  protected readonly entityName = 'BrokerAccount';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.brokerAccount);
  }

  /** The customer's accounts (removed ones and the owner's data feed left out). */
  listFor(userId: string): Promise<BrokerAccount[]> {
    return this.prisma.brokerAccount.findMany({
      where: { userId, deletedAt: null, isDataFeed: false },
      orderBy: { createdAt: 'asc' },
    });
  }

  findOwned(userId: string, id: string): Promise<BrokerAccount | null> {
    return this.prisma.brokerAccount.findFirst({
      where: { id, userId, deletedAt: null, isDataFeed: false },
    });
  }

  /** Including a removed row: (user, server, login) is unique, so reconnecting reuses it. */
  findByKey(userId: string, server: string, login: string): Promise<BrokerAccount | null> {
    return this.prisma.brokerAccount.findUnique({
      where: { userId_server_login: { userId, server, login } },
    });
  }

  countActive(userId: string, exceptId?: string): Promise<number> {
    return this.prisma.brokerAccount.count({
      where: {
        userId,
        deletedAt: null,
        isDataFeed: false,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
    });
  }

  /** `maxBrokerAccounts` of the current plan, or null without an entitled subscription. */
  async accountLimit(userId: string): Promise<number | null> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true, plan: { select: { maxBrokerAccounts: true } } },
    });
    if (!sub || !ENTITLED_STATUSES.includes(sub.status)) return null;
    return sub.plan.maxBrokerAccounts;
  }

  /** True when the current subscription may auto-trade (TRIAL/ACTIVE and the plan allows it). */
  async planAllowsAutoTrading(userId: string): Promise<boolean> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true, plan: { select: { allowAutoTrading: true } } },
    });
    return sub !== null && AUTO_TRADING_STATUSES.includes(sub.status) && sub.plan.allowAutoTrading;
  }

  setAutoTrade(id: string, enabled: boolean): Promise<BrokerAccount> {
    return this.prisma.brokerAccount.update({ where: { id }, data: { autoTradeEnabled: enabled } });
  }

  /** Append-only audit trail (ARCHITECTURE §7). */
  async audit(entry: {
    actorId: string;
    action: string;
    entityId: string;
    ip: string | null;
    meta?: Prisma.InputJsonValue;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        entity: 'BrokerAccount',
        entityId: entry.entityId,
        ip: entry.ip,
        ...(entry.meta === undefined ? {} : { meta: entry.meta }),
      },
    });
  }
}
