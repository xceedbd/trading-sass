import { BaseRepository, inject, injectable } from '@app/core';
import type {
  BrokerAccount,
  Prisma,
  PrismaClient,
  Symbol as SymbolRow,
  SymbolMap,
  Trade,
  TradeEventType,
} from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

export type TradeWithSymbol = Trade & { symbol: { name: string } };
export type SymbolWithMap = SymbolRow & { maps: SymbolMap[] };

export interface PlacedUpdate {
  status: 'OPEN' | 'PENDING';
  brokerOrderId: string | null;
  brokerPositionId: string | null;
  openedAt: Date | null;
  events: { type: TradeEventType; payload: Prisma.InputJsonValue }[];
}

const withSymbol = { symbol: { select: { name: true } } } as const;

/** Trades, their events, and the account/symbol rows a trade needs. */
@injectable()
export class TradesRepository extends BaseRepository<
  Trade,
  Prisma.TradeWhereInput,
  Prisma.TradeUncheckedCreateInput,
  Prisma.TradeUncheckedUpdateInput,
  Prisma.TradeOrderByWithRelationInput
> {
  protected readonly entityName = 'Trade';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.trade);
  }

  account(userId: string, id: string): Promise<BrokerAccount | null> {
    return this.prisma.brokerAccount.findFirst({
      where: { id, userId, deletedAt: null, isDataFeed: false },
    });
  }

  /** The symbol with its mapping for one broker server (if any). */
  symbol(symbolId: string, brokerServer: string): Promise<SymbolWithMap | null> {
    return this.prisma.symbol.findUnique({
      where: { id: symbolId },
      include: { maps: { where: { brokerServer } } },
    });
  }

  byIdempotencyKey(key: string): Promise<TradeWithSymbol | null> {
    return this.prisma.trade.findUnique({ where: { idempotencyKey: key }, include: withSymbol });
  }

  createQueued(data: Prisma.TradeUncheckedCreateInput): Promise<TradeWithSymbol> {
    return this.prisma.trade.create({ data: { ...data, status: 'QUEUED' }, include: withSymbol });
  }

  markPlaced(id: string, update: PlacedUpdate): Promise<TradeWithSymbol> {
    return this.prisma.trade.update({
      where: { id },
      data: {
        status: update.status,
        brokerOrderId: update.brokerOrderId,
        brokerPositionId: update.brokerPositionId,
        openedAt: update.openedAt,
        events: { create: update.events },
      },
      include: withSymbol,
    });
  }

  markRejected(id: string, message: string, payload: Prisma.InputJsonValue): Promise<Trade> {
    return this.prisma.trade.update({
      where: { id },
      data: {
        status: 'REJECTED',
        errorMessage: message,
        events: { create: { type: 'ORDER_REJECTED', payload } },
      },
    });
  }

  markFailed(id: string, message: string): Promise<Trade> {
    return this.prisma.trade.update({
      where: { id },
      data: { status: 'FAILED', errorMessage: message, events: { create: { type: 'ERROR' } } },
    });
  }

  findForUser(userId: string, id: string): Promise<TradeWithSymbol | null> {
    return this.prisma.trade.findFirst({ where: { id, userId }, include: withSymbol });
  }

  async page(
    userId: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: TradeWithSymbol[]; total: number }> {
    const where = { userId };
    const [items, total] = await Promise.all([
      this.prisma.trade.findMany({
        where,
        include: withSymbol,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.trade.count({ where }),
    ]);
    return { items, total };
  }
}
