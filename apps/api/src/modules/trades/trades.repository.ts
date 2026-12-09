import { BaseRepository, inject, injectable } from '@app/core';
import type {
  BrokerAccount,
  Prisma,
  PrismaClient,
  Symbol as SymbolRow,
  SymbolMap,
  Trade,
} from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

export type TradeWithSymbol = Trade & { symbol: { name: string } };
export type SymbolWithMap = SymbolRow & { maps: SymbolMap[] };

const withSymbol = { symbol: { select: { name: true } } } as const;

/** Trade reads, and the account/symbol rows a trade needs (writes: `TradeStore` in @app/trading). */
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
