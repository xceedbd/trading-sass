import type { Timeframe } from '@app/shared';

/** Candle store (CandleRepository from @app/market-data in production). */
export interface ICandleSource {
  range(
    symbolId: string,
    timeframe: Timeframe,
    from: Date,
    to: Date,
  ): Promise<
    { time: Date; open: string; high: string; low: string; close: string; volume: number }[]
  >;
}
