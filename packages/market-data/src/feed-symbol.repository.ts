import type { PrismaClient } from '@app/database';

export interface FeedSymbol {
  id: string;
  name: string;
  /** Name on the data-feed broker account (e.g. XAUUSDm on Exness). */
  feedSymbol: string;
}

/** Active platform symbols with their feed names. Prisma only. */
export class FeedSymbolRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async active(): Promise<FeedSymbol[]> {
    return this.prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, name: true, feedSymbol: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async byId(id: string): Promise<FeedSymbol | null> {
    return this.prisma.symbol.findUnique({
      where: { id },
      select: { id: true, name: true, feedSymbol: true },
    });
  }
}
