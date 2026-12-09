import { Prisma, type PrismaClient } from '@app/database';
import type { Timeframe } from '@app/shared';
import type { OhlcCandle } from './types.js';

const CHUNK = 1_000;

/** Candle rows (composite key symbol + timeframe + open time). Prisma only. */
export class CandleRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Inserts candles, ignoring ones already stored (closed broker candles never change). */
  async insertMany(
    symbolId: string,
    timeframe: Timeframe,
    candles: readonly OhlcCandle[],
  ): Promise<number> {
    let inserted = 0;
    for (let i = 0; i < candles.length; i += CHUNK) {
      const result = await this.prisma.candle.createMany({
        data: candles
          .slice(i, i + CHUNK)
          .map((c) => CandleRepository.toRow(symbolId, timeframe, c)),
        skipDuplicates: true,
      });
      inserted += result.count;
    }
    return inserted;
  }

  /** Creates or replaces one candle (resampled candles may be rebuilt). */
  async upsert(symbolId: string, timeframe: Timeframe, candle: OhlcCandle): Promise<void> {
    const prices = {
      open: new Prisma.Decimal(candle.open),
      high: new Prisma.Decimal(candle.high),
      low: new Prisma.Decimal(candle.low),
      close: new Prisma.Decimal(candle.close),
      volume: candle.volume,
    };
    await this.prisma.candle.upsert({
      where: { symbolId_timeframe_time: { symbolId, timeframe, time: candle.time } },
      create: { symbolId, timeframe, time: candle.time, ...prices },
      update: prices,
    });
  }

  /** Replaces all candles of a timeframe in [from, to) with `candles` (backfill rebuild). */
  async replaceRange(
    symbolId: string,
    timeframe: Timeframe,
    from: Date,
    to: Date,
    candles: readonly OhlcCandle[],
  ): Promise<void> {
    await this.prisma.candle.deleteMany({
      where: { symbolId, timeframe, time: { gte: from, lt: to } },
    });
    await this.insertMany(symbolId, timeframe, candles);
  }

  /** Candles with open time in [from, to), oldest first. */
  async range(symbolId: string, timeframe: Timeframe, from: Date, to: Date): Promise<OhlcCandle[]> {
    const rows = await this.prisma.candle.findMany({
      where: { symbolId, timeframe, time: { gte: from, lt: to } },
      orderBy: { time: 'asc' },
    });
    return rows.map((row) => CandleRepository.fromRow(row));
  }

  /** The latest `limit` candles, oldest first. */
  async latest(symbolId: string, timeframe: Timeframe, limit: number): Promise<OhlcCandle[]> {
    const rows = await this.prisma.candle.findMany({
      where: { symbolId, timeframe },
      orderBy: { time: 'desc' },
      take: limit,
    });
    return rows.reverse().map((row) => CandleRepository.fromRow(row));
  }

  async latestTime(symbolId: string, timeframe: Timeframe): Promise<Date | null> {
    const row = await this.prisma.candle.findFirst({
      where: { symbolId, timeframe },
      orderBy: { time: 'desc' },
      select: { time: true },
    });
    return row?.time ?? null;
  }

  private static toRow(
    symbolId: string,
    timeframe: Timeframe,
    c: OhlcCandle,
  ): Prisma.CandleCreateManyInput {
    return {
      symbolId,
      timeframe,
      time: c.time,
      open: new Prisma.Decimal(c.open),
      high: new Prisma.Decimal(c.high),
      low: new Prisma.Decimal(c.low),
      close: new Prisma.Decimal(c.close),
      volume: c.volume,
    };
  }

  private static fromRow(row: {
    time: Date;
    open: Prisma.Decimal;
    high: Prisma.Decimal;
    low: Prisma.Decimal;
    close: Prisma.Decimal;
    volume: number;
  }): OhlcCandle {
    return {
      time: row.time,
      open: row.open.toFixed(),
      high: row.high.toFixed(),
      low: row.low.toFixed(),
      close: row.close.toFixed(),
      volume: row.volume,
    };
  }
}
