import type { PrismaClient, TradingStyle, UserSymbol } from '@app/database';
import type { CurrentSubscription } from './entitlement-policy.js';
import { ENTITLED_STATUSES } from './entitlement-policy.js';

export interface ChosenSymbol {
  symbolId: string;
  styles: TradingStyle[];
}

/** A selection of one symbol with the owner's current subscription (signal fan-out). */
export type SelectionWithOwner = UserSymbol & {
  user: { subscriptions: CurrentSubscription[] };
};

/**
 * `user_symbols` rows and the subscription data entitlement needs (F-030).
 * Not a `BaseRepository`: the table has a composite key (userId, symbolId).
 */
export class UserSymbolRepository {
  constructor(private readonly prisma: PrismaClient) {}

  forUser(userId: string): Promise<UserSymbol[]> {
    return this.prisma.userSymbol.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  }

  /** The user's latest subscription that isn't cancelled, with its plan limits. */
  currentSubscription(userId: string): Promise<CurrentSubscription | null> {
    return this.prisma.subscription.findFirst({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true,
        plan: { select: { code: true, name: true, maxSymbols: true, allowedStyles: true } },
      },
    });
  }

  /** Ids of the given symbols that exist and are active. */
  async activeSymbolIds(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.symbol.findMany({
      where: { id: { in: [...ids] }, isActive: true },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Replaces the whole selection in one transaction. Symbols kept keep their
   * `createdAt` (their place in the limit order); new ones are appended.
   */
  async replace(userId: string, chosen: readonly ChosenSymbol[]): Promise<void> {
    const ids = chosen.map((c) => c.symbolId);
    await this.prisma.$transaction(async (tx) => {
      await tx.userSymbol.deleteMany({ where: { userId, symbolId: { notIn: ids } } });
      for (const c of chosen) {
        await tx.userSymbol.upsert({
          where: { userId_symbolId: { userId, symbolId: c.symbolId } },
          create: { userId, symbolId: c.symbolId, styles: c.styles },
          update: { styles: c.styles },
        });
      }
    });
  }

  /** Selections (without styles) of several users, for limit ordering. */
  forUsers(
    userIds: readonly string[],
  ): Promise<Pick<UserSymbol, 'userId' | 'symbolId' | 'styles' | 'createdAt'>[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return this.prisma.userSymbol.findMany({
      where: { userId: { in: [...userIds] } },
      select: { userId: true, symbolId: true, styles: true, createdAt: true },
    });
  }

  /** Everyone who chose this symbol and has a subscription that receives signals. */
  selectionsOf(symbolId: string): Promise<SelectionWithOwner[]> {
    return this.prisma.userSymbol.findMany({
      where: {
        symbolId,
        user: {
          status: 'ACTIVE',
          subscriptions: { some: { status: { in: [...ENTITLED_STATUSES] } } },
        },
      },
      include: {
        user: {
          select: {
            subscriptions: {
              where: { status: { not: 'CANCELLED' } },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                status: true,
                plan: { select: { code: true, name: true, maxSymbols: true, allowedStyles: true } },
              },
            },
          },
        },
      },
    });
  }
}
