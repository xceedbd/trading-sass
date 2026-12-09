import type { Prisma, PrismaClient, Trade, TradeEventType, TradeStatus } from '@app/database';

export interface SyncAccount {
  id: string;
  userId: string;
  providerAccountId: string;
}

export type SyncTrade = Trade & { signal: { status: string; expiresAt: Date } | null };

type Event = { type: TradeEventType; payload?: Prisma.InputJsonValue };

/** Trades that a sync may still need to look at on the broker. */
const MANAGED: TradeStatus[] = ['PENDING', 'OPEN', 'PARTIALLY_CLOSED'];
/** QUEUED/FAILED rows without an order id may have reached the broker after all. */
const UNCONFIRMED: TradeStatus[] = ['QUEUED', 'FAILED'];

/** Prisma access for the trade manager (F-038). Status changes are conditional (compare-and-set). */
export class TradeManagementRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private static where(since: Date, settled: Date): Prisma.TradeWhereInput {
    return {
      OR: [
        { status: { in: MANAGED } },
        {
          status: { in: UNCONFIRMED },
          brokerOrderId: null,
          createdAt: { gte: since, lte: settled },
        },
      ],
    };
  }

  /** Connected accounts that have trades to sync. `settled`: ignore rows still being sent. */
  async accounts(since: Date, settled: Date): Promise<SyncAccount[]> {
    const rows = await this.prisma.brokerAccount.findMany({
      where: {
        providerAccountId: { not: null },
        deletedAt: null,
        trades: { some: TradeManagementRepository.where(since, settled) },
      },
      select: { id: true, userId: true, providerAccountId: true },
      orderBy: { id: 'asc' },
    });
    return rows.flatMap((r) =>
      r.providerAccountId === null ? [] : [{ ...r, providerAccountId: r.providerAccountId }],
    );
  }

  trades(accountId: string, since: Date, settled: Date): Promise<SyncTrade[]> {
    return this.prisma.trade.findMany({
      where: { brokerAccountId: accountId, ...TradeManagementRepository.where(since, settled) },
      include: { signal: { select: { status: true, expiresAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Moves the trade from `from` with the update + events; false when another run got there first. */
  async transition(
    id: string,
    from: TradeStatus,
    data: Prisma.TradeUncheckedUpdateManyInput,
    events: Event[],
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.trade.updateMany({ where: { id, status: from }, data });
      if (count === 1 && events.length > 0) {
        await tx.tradeEvent.createMany({
          data: events.map((e) => ({
            tradeId: id,
            type: e.type,
            ...(e.payload === undefined ? {} : { payload: e.payload }),
          })),
        });
      }
      return count === 1;
    });
  }

  /** Sets `field` once (null -> now) with its event; false when it was already set. */
  async stampOnce(
    id: string,
    field: 'tp1HitAt' | 'breakevenAt',
    at: Date,
    data: Prisma.TradeUncheckedUpdateManyInput,
    event: Event | null,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.trade.updateMany({
        where: { id, [field]: null },
        data: { ...data, [field]: at },
      });
      if (count === 1 && event !== null) {
        await tx.tradeEvent.create({
          data: {
            tradeId: id,
            type: event.type,
            ...(event.payload === undefined ? {} : { payload: event.payload }),
          },
        });
      }
      return count === 1;
    });
  }

  async update(id: string, data: Prisma.TradeUncheckedUpdateInput, event?: Event): Promise<void> {
    await this.prisma.trade.update({
      where: { id },
      data: {
        ...data,
        ...(event === undefined
          ? {}
          : {
              events: {
                create: {
                  type: event.type,
                  ...(event.payload === undefined ? {} : { payload: event.payload }),
                },
              },
            }),
      },
    });
  }
}
