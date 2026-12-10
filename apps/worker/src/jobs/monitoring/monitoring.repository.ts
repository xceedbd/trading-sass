import type { PrismaClient } from '@app/database';

/** Prisma reads for the system monitor (F-043). */
export class MonitoringRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Open time of the newest stored M1 candle per active symbol (null: none yet). */
  async latestM1(): Promise<{ symbol: string; time: Date | null }[]> {
    const symbols = await this.prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
    });
    const latest = await this.prisma.candle.groupBy({
      by: ['symbolId'],
      where: { timeframe: 'M1', symbolId: { in: symbols.map((s) => s.id) } },
      _max: { time: true },
    });
    const bySymbol = new Map(latest.map((r) => [r.symbolId, r._max.time]));
    return symbols.map((s) => ({ symbol: s.name, time: bySymbol.get(s.id) ?? null }));
  }

  /** Orders that failed or were rejected since `since` (manual and auto). */
  failedOrders(since: Date): Promise<number> {
    return this.prisma.trade.count({
      where: { status: { in: ['FAILED', 'REJECTED'] }, createdAt: { gte: since } },
    });
  }

  /** Who gets monitoring alerts: active admins. */
  async adminIds(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
