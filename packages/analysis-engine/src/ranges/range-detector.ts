import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { RangeConfig } from '../config/range-config.js';
import type { RangeInput } from '../zones/types.js';
import type { RangeDeviation, TradingRange } from './types.js';

export interface RangeDetectorInput {
  series: CandleSeries;
  atr: readonly (number | null)[];
}

interface Pending {
  side: RangeDeviation['side'];
  startIndex: number;
  extreme: number;
  closedOutside: boolean;
}

/**
 * Significant ranges (DETECTION_RULES §6), left to right with no look-ahead:
 *
 * - **Forms** at bar j when the last `minRangeCandles` bars have a height
 *   ≤ `rangeMaxAtr × ATR[j]` and their high and low are each touched
 *   (wick within `touchToleranceAtr × ATR`) ≥ `minTouches` separate times.
 *   Bounds are fixed at formation.
 * - **Deviation:** price trades outside by ≤ `deviationMaxPct` % of the
 *   height and closes back inside within `deviationMaxCandles` candles.
 * - **Breakout** (range ends): a close outside that goes further than that,
 *   or does not come back in time. The next range can only start after it.
 */
export class RangeDetector implements IDetector<RangeDetectorInput, TradingRange[]> {
  readonly name = 'RangeDetector';

  constructor(private readonly config: RangeConfig = RangeConfig.defaults()) {}

  detect({ series, atr }: RangeDetectorInput): TradingRange[] {
    const ranges: TradingRange[] = [];
    const { minRangeCandles } = this.config.params;
    let searchFrom = 0;
    let j = minRangeCandles - 1;
    while (j < series.length) {
      const formed = j - minRangeCandles + 1 >= searchFrom ? this.form(series, atr, j) : null;
      if (!formed) {
        j++;
        continue;
      }
      this.follow(series, formed);
      ranges.push(formed);
      if (formed.breakout === null) break;
      searchFrom = formed.breakout.index;
      j = Math.max(j + 1, searchFrom + minRangeCandles - 1);
    }
    return ranges;
  }

  /** Zone-builder input: each range with its last bar (active ranges end at the last bar). */
  static asZoneInputs(ranges: readonly TradingRange[], lastIndex: number): RangeInput[] {
    return ranges.map((r) => ({
      startIndex: r.startIndex,
      endIndex: r.endIndex ?? lastIndex,
      top: r.top,
      bottom: r.bottom,
    }));
  }

  private form(
    series: CandleSeries,
    atr: readonly (number | null)[],
    j: number,
  ): TradingRange | null {
    const p = this.config.params;
    const atrJ = atr[j];
    if (atrJ === null || atrJ === undefined) return null;
    const start = j - p.minRangeCandles + 1;
    let top = series.at(start).high;
    let bottom = series.at(start).low;
    for (let k = start + 1; k <= j; k++) {
      top = Math.max(top, series.at(k).high);
      bottom = Math.min(bottom, series.at(k).low);
    }
    if (top - bottom > p.rangeMaxAtr * atrJ) return null;
    const tolerance = p.touchToleranceAtr * atrJ;
    const topTouches = RangeDetector.touches(
      series,
      start,
      j,
      (k) => series.at(k).high >= top - tolerance,
    );
    const bottomTouches = RangeDetector.touches(
      series,
      start,
      j,
      (k) => series.at(k).low <= bottom + tolerance,
    );
    if (topTouches < p.minTouches || bottomTouches < p.minTouches) return null;
    return {
      id: `range:${String(start)}-${String(j)}`,
      top,
      bottom,
      startIndex: start,
      createdAt: j,
      endIndex: null,
      breakout: null,
      deviations: [],
      topTouches,
      bottomTouches,
    };
  }

  /** Separate touch episodes (consecutive touching bars count once). */
  private static touches(
    series: CandleSeries,
    from: number,
    to: number,
    touching: (k: number) => boolean,
  ): number {
    let count = 0;
    let previous = false;
    for (let k = from; k <= to; k++) {
      const now = touching(k);
      if (now && !previous) count++;
      previous = now;
    }
    return count;
  }

  /** Walks forward from formation recording deviations until a breakout. */
  private follow(series: CandleSeries, range: TradingRange): void {
    const p = this.config.params;
    const height = range.top - range.bottom;
    // Exact: outside distance × 100 ≤ pct × height.
    const withinLimit = (distance: number): boolean => distance * 100 <= p.deviationMaxPct * height;
    let pending: Pending | null = null;
    for (let k = range.createdAt + 1; k < series.length; k++) {
      const bar = series.at(k);
      const above = bar.high > range.top;
      const below = bar.low < range.bottom;
      if (!pending && (above || below)) {
        const side = above ? 'up' : 'down';
        pending = {
          side,
          startIndex: k,
          extreme: side === 'up' ? bar.high : bar.low,
          closedOutside: false,
        };
      } else if (pending) {
        pending.extreme =
          pending.side === 'up'
            ? Math.max(pending.extreme, bar.high)
            : Math.min(pending.extreme, bar.low);
      }
      if (!pending) continue;
      const distance =
        pending.side === 'up' ? pending.extreme - range.top : range.bottom - pending.extreme;
      const closeOutside = pending.side === 'up' ? bar.close > range.top : bar.close < range.bottom;
      if (closeOutside) {
        pending.closedOutside = true;
        if (!withinLimit(distance) || k - pending.startIndex >= p.deviationMaxCandles) {
          range.breakout = { index: k, direction: pending.side };
          range.endIndex = k - 1;
          return;
        }
        continue;
      }
      // Closed back inside (or never closed outside).
      if (withinLimit(distance)) {
        range.deviations.push({
          side: pending.side,
          startIndex: pending.startIndex,
          endIndex: k,
          extreme: pending.extreme,
        });
      }
      pending = null;
    }
  }
}
