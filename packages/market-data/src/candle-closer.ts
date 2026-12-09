import type { Timeframe } from '@app/shared';
import type { CandleRepository } from './candle.repository.js';
import { CandleResampler } from './candle-resampler.js';
import { DERIVED_TIMEFRAMES, SOURCE_TIMEFRAME, TimeBuckets } from './time-buckets.js';
import type { CandleClosedEvent } from './types.js';

const MINUTE = 60_000;

/**
 * Closes higher-timeframe candles as new M1 candles arrive (live ingest).
 * A bucket closes when its last minute arrives, or when the next M1 lands in
 * a later bucket (no ticks in the last minute). Each closed bucket is rebuilt
 * from its source timeframe in the database and upserted, lower timeframes
 * first, so re-running is harmless.
 */
export class CandleCloser {
  private readonly resampler: CandleResampler;

  constructor(
    private readonly candles: CandleRepository,
    private readonly buckets: TimeBuckets = new TimeBuckets(),
  ) {
    this.resampler = new CandleResampler(buckets);
  }

  /**
   * @param newM1 open times of M1 candles just stored, oldest first
   * @param previousM1 open time of the M1 candle stored before them, if any
   * @returns one event per closed candle, M1 included, in time then timeframe order
   */
  async close(
    symbolId: string,
    newM1: readonly Date[],
    previousM1: Date | null,
  ): Promise<CandleClosedEvent[]> {
    const events: CandleClosedEvent[] = [];
    let previous = previousM1;
    for (const time of newM1) {
      events.push({ symbolId, timeframe: 'M1', time });
      for (const tf of DERIVED_TIMEFRAMES) {
        for (const start of this.closedAt(tf, time, previous)) {
          const source = SOURCE_TIMEFRAME[tf] ?? 'M1';
          const sources = await this.candles.range(
            symbolId,
            source,
            start,
            this.buckets.nextStart(start, tf),
          );
          const candle = this.resampler.bucket(sources, tf, start);
          if (!candle) continue;
          await this.candles.upsert(symbolId, tf, candle);
          events.push({ symbolId, timeframe: tf, time: start });
        }
      }
      previous = time;
    }
    return events;
  }

  /** Buckets of `tf` that close when the M1 candle at `time` arrives after `previous`. */
  private closedAt(tf: Timeframe, time: Date, previous: Date | null): Date[] {
    const closed: Date[] = [];
    if (previous) {
      const before = this.buckets.startOf(previous, tf);
      const closedByLastMinute =
        previous.getTime() + MINUTE === this.buckets.nextStart(before, tf).getTime();
      if (!closedByLastMinute && before.getTime() !== this.buckets.startOf(time, tf).getTime())
        closed.push(before);
    }
    const current = this.buckets.startOf(time, tf);
    if (time.getTime() + MINUTE === this.buckets.nextStart(current, tf).getTime())
      closed.push(current);
    return closed;
  }
}
