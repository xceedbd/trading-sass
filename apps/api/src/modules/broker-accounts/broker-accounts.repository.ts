import { ENTITLED_STATUSES } from '@app/billing';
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
}
