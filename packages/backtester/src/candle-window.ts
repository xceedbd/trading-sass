import type { Candle } from '@app/analysis-engine';
import { TIMEFRAME_MINUTES, type Timeframe } from '@app/shared';

/**
 * Candles of one timeframe with their close times, so the backtester can
 * give the engine exactly the bars that were closed at a moment (no
 * look-ahead). Months close at the next calendar month (UTC).
 */
export class CandleWindow {
  readonly closeTimes: readonly number[];

  constructor(
    readonly timeframe: Timeframe,
    readonly candles: readonly Candle[],
  ) {
    this.closeTimes = candles.map((c) => CandleWindow.closeTime(c.time, timeframe));
  }

  static closeTime(openTime: number, timeframe: Timeframe): number {
    if (timeframe === 'MN1') {
      const open = new Date(openTime);
      return Date.UTC(open.getUTCFullYear(), open.getUTCMonth() + 1, 1);
    }
    return openTime + TIMEFRAME_MINUTES[timeframe] * 60_000;
  }

  /** Number of candles closed at `time` (close time ≤ time). */
  closedCount(time: number): number {
    let lo = 0;
    let hi = this.closeTimes.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((this.closeTimes[mid] ?? Infinity) <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The last `lookback` candles closed at `time`. */
  closedAt(time: number, lookback: number): Candle[] {
    const end = this.closedCount(time);
    return this.candles.slice(Math.max(0, end - lookback), end);
  }
}
