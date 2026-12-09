import { BaseRepository, inject, injectable } from '@app/core';
import type { Candle, Prisma, PrismaClient, Signal, Timeframe } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

export type SignalWithSymbol = Signal & { symbol: { name: string; digits: number } };

/** Which signals a caller may see: everything (admin) or these symbol/style pairs. */
export type SignalScope = 'ALL' | { symbolId: string; styles: string[] }[];

export interface SignalFilter {
  symbolId?: string | undefined;
  style?: Signal['style'] | undefined;
  status?: Signal['status'] | undefined;
}

const withSymbol = { symbol: { select: { name: true, digits: true } } } as const;

@injectable()
export class SignalsRepository extends BaseRepository<
  Signal,
  Prisma.SignalWhereInput,
  Prisma.SignalUncheckedCreateInput,
  Prisma.SignalUncheckedUpdateInput,
  Prisma.SignalOrderByWithRelationInput
> {
  protected readonly entityName = 'Signal';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.signal);
  }

  /** `null` when the scope is empty (nothing visible). */
  static where(scope: SignalScope, filter: SignalFilter = {}): Prisma.SignalWhereInput | null {
    const own: Prisma.SignalWhereInput = {
      ...(filter.symbolId === undefined ? {} : { symbolId: filter.symbolId }),
      ...(filter.style === undefined ? {} : { style: filter.style }),
      ...(filter.status === undefined ? {} : { status: filter.status }),
    };
    if (scope === 'ALL') return own;
    const pairs = scope.filter((p) => p.styles.length > 0);
    if (pairs.length === 0) return null;
    return {
      AND: [
        own,
        {
          OR: pairs.map((p) => ({
            symbolId: p.symbolId,
            style: { in: p.styles as Signal['style'][] },
          })),
        },
      ],
    };
  }

  async page(
    where: Prisma.SignalWhereInput,
    page: number,
    pageSize: number,
  ): Promise<{ items: SignalWithSymbol[]; total: number }> {
    const [items, total] = await Promise.all([
      this.prisma.signal.findMany({
        where,
        include: withSymbol,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.signal.count({ where }),
    ]);
    return { items, total };
  }

  findWithSymbol(id: string): Promise<SignalWithSymbol | null> {
    return this.prisma.signal.findUnique({ where: { id }, include: withSymbol });
  }

  /** Status counts and summed result (in R) of the visible signals. */
  async stats(where: Prisma.SignalWhereInput) {
    return this.prisma.signal.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
      _sum: { resultR: true },
    });
  }

  candles(symbolId: string, timeframe: Timeframe, from: Date, to: Date): Promise<Candle[]> {
    return this.prisma.candle.findMany({
      where: { symbolId, timeframe, time: { gte: from, lte: to } },
      orderBy: { time: 'asc' },
    });
  }
}
