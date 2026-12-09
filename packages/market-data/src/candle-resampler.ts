import type { Timeframe } from '@app/shared';
import { DecimalString } from './decimal.js';
import { TimeBuckets } from './time-buckets.js';
import type { OhlcCandle } from './types.js';

/**
 * Builds higher-timeframe candles from lower ones: open = first open,
 * close = last close, high/low = extremes (exact decimal comparison),
 * volume = sum. Pure; the same code is used for backfill and live closes.
 */
export class CandleResampler {
  constructor(private readonly buckets: TimeBuckets = new TimeBuckets()) {}

  /** One candle for the bucket opening at `start`, from sources inside it (any order); null if none. */
  bucket(sources: readonly OhlcCandle[], tf: Timeframe, start: Date): OhlcCandle | null {
    const end = this.buckets.nextStart(start, tf).getTime();
    const inside = sources
      .filter((c) => c.time.getTime() >= start.getTime() && c.time.getTime() < end)
      .sort((a, b) => a.time.getTime() - b.time.getTime());
    const first = inside[0];
    const last = inside.at(-1);
    if (!first || !last) return null;
    return {
      time: start,
      open: first.open,
      close: last.close,
      high: inside.reduce((h, c) => DecimalString.max(h, c.high), first.high),
      low: inside.reduce((l, c) => DecimalString.min(l, c.low), first.low),
      volume: inside.reduce((v, c) => v + c.volume, 0),
    };
  }

  /**
   * All closed buckets of `tf` covered by `sources` (sorted or not), skipping
   * buckets that open before `from` (partial at the start) or are still open at `now`.
   */
  all(sources: readonly OhlcCandle[], tf: Timeframe, from: Date, now: Date): OhlcCandle[] {
    const groups = new Map<number, OhlcCandle[]>();
    for (const candle of sources) {
      const start = this.buckets.startOf(candle.time, tf).getTime();
      const group = groups.get(start) ?? [];
      group.push(candle);
      groups.set(start, group);
    }
    return [...groups.entries()]
      .filter(
        ([start]) => start >= from.getTime() && this.buckets.isClosed(new Date(start), tf, now),
      )
      .sort(([a], [b]) => a - b)
      .flatMap(([start, group]) => this.bucket(group, tf, new Date(start)) ?? []);
  }
}
