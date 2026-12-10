import { BaseRepository, inject, injectable } from '@app/core';
import type { Prisma, PrismaClient, User } from '@app/database';
import { LIVE_TRADE_STATUSES } from '@app/trading';
import { API_TOKENS } from '../../bootstrap/tokens.js';

const OPEN_SIGNALS = ['PENDING', 'TRIGGERED', 'TP1_HIT'] as const;

export const adminUserInclude = {
  subscriptions: {
    where: { status: { not: 'CANCELLED' } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: { plan: { select: { code: true, name: true } } },
  },
  _count: {
    select: {
      brokerAccounts: { where: { deletedAt: null } },
      trades: { where: { status: { in: [...LIVE_TRADE_STATUSES] } } },
    },
  },
} satisfies Prisma.UserInclude;

export type AdminUserRow = Prisma.UserGetPayload<{ include: typeof adminUserInclude }>;

/** Prisma reads for the admin dashboard and user management (F-040). */
@injectable()
export class AdminRepository extends BaseRepository<
  User,
  Prisma.UserWhereInput,
  Prisma.UserUncheckedCreateInput,
  Prisma.UserUncheckedUpdateInput,
  Prisma.UserOrderByWithRelationInput
> {
  protected readonly entityName = 'User';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.user);
  }

  async userCounts(since: Date) {
    const [byStatus, recent] = await Promise.all([
      this.prisma.user.groupBy({
        by: ['status'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { gte: since } } }),
    ]);
    return { byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })), recent };
  }

  async subscriptionCounts() {
    const [byStatus, activeByPlan] = await Promise.all([
      this.prisma.subscription.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.subscription.groupBy({
        by: ['planId'],
        where: { status: 'ACTIVE' },
        _count: { _all: true },
      }),
    ]);
    const plans = await this.prisma.plan.findMany({
      where: { id: { in: activeByPlan.map((r) => r.planId) } },
      select: { id: true, code: true, name: true, priceUsd: true, sortOrder: true },
      orderBy: { sortOrder: 'asc' },
    });
    const active = new Map(activeByPlan.map((r) => [r.planId, r._count._all]));
    return {
      byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })),
      byPlan: plans.map((p) => ({ ...p, active: active.get(p.id) ?? 0 })),
    };
  }

  async signalCounts(dayAgo: Date, weekAgo: Date) {
    const [last24h, last7d, open] = await Promise.all([
      this.prisma.signal.count({ where: { createdAt: { gte: dayAgo } } }),
      this.prisma.signal.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.signal.count({ where: { status: { in: [...OPEN_SIGNALS] } } }),
    ]);
    return { last24h, last7d, open };
  }

  async tradeCounts(dayStart: Date) {
    const [open, openedToday, closedToday, failedToday] = await Promise.all([
      this.prisma.trade.count({ where: { status: { in: [...LIVE_TRADE_STATUSES] } } }),
      this.prisma.trade.count({ where: { openedAt: { gte: dayStart } } }),
      this.prisma.trade.count({ where: { status: 'CLOSED', closedAt: { gte: dayStart } } }),
      this.prisma.trade.count({
        where: { status: { in: ['FAILED', 'REJECTED'] }, createdAt: { gte: dayStart } },
      }),
    ]);
    return { open, openedToday, closedToday, failedToday };
  }

  async users(where: Prisma.UserWhereInput, skip: number, take: number) {
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: adminUserInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { rows, total };
  }

  async user(id: string): Promise<{ row: AdminUserRow; autoTrading: number } | null> {
    const row = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: adminUserInclude,
    });
    if (row === null) return null;
    return { row, autoTrading: await this.autoTradingCount(id) };
  }

  autoTradingCount(userId: string): Promise<number> {
    return this.prisma.brokerAccount.count({
      where: { userId, deletedAt: null, autoTradeEnabled: true },
    });
  }

  async autoTradingCounts(userIds: string[]): Promise<Map<string, number>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.prisma.brokerAccount.groupBy({
      by: ['userId'],
      where: { userId: { in: userIds }, deletedAt: null, autoTradeEnabled: true },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.userId, r._count._all]));
  }

  /**
   * Suspend: status SUSPENDED, every session revoked, auto trading off on all
   * accounts. Reactivate: ACTIVE, or PENDING_VERIFICATION when the email was
   * never verified (auto trading stays off). One
   * transaction with the audit row.
   */
  async setStatus(
    userId: string,
    status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED',
    audit: { actorId: string; reason: string; ip: string | null; from: string },
    at: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { status } });
      let autoTradingStopped = 0;
      if (status === 'SUSPENDED') {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: at },
        });
        autoTradingStopped = (
          await tx.brokerAccount.updateMany({
            where: { userId, autoTradeEnabled: true },
            data: { autoTradeEnabled: false },
          })
        ).count;
      }
      await tx.auditLog.create({
        data: {
          actorId: audit.actorId,
          action: status === 'SUSPENDED' ? 'USER_SUSPEND' : 'USER_REACTIVATE',
          entity: 'User',
          entityId: userId,
          ip: audit.ip,
          meta: { reason: audit.reason, from: audit.from, autoTradingStopped },
        },
      });
    });
  }
}
