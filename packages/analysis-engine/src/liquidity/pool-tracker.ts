import type { CandleSeries } from '../core/candle.js';
import type { LineAnchors, LiquidityOutcome, LiquiditySide } from './types.js';

export interface PoolLevel {
  side: LiquiditySide;
  createdAt: number;
  /** Horizontal level in points, or a line. */
  price: number;
  line: LineAnchors | null;
}

export interface PoolEnd {
  endedAt: number;
  outcome: LiquidityOutcome;
}

/**
 * Follows a liquidity level after it exists (DETECTION_RULES §4):
 * - `taken`: a candle closes beyond the level;
 * - `swept`: a wick trades ≥ `sweepMinAtr × ATR` beyond it and the candle
 *   closes back inside.
 * Smaller pokes leave the pool alive. Line levels are compared exactly with
 * integer cross-multiplication; only the ATR threshold is fractional.
 */
export class PoolTracker {
  constructor(private readonly sweepMinAtr: number) {}

  track(series: CandleSeries, atr: readonly (number | null)[], level: PoolLevel): PoolEnd | null {
    for (let j = level.createdAt + 1; j < series.length; j++) {
      const bar = series.at(j);
      const buy = level.side === 'buy';
      // beyond(x) > 0 ⇔ x is beyond the level (above for buy-side, below for sell-side), scaled by the line run.
      const beyond = (x: number): number => PoolTracker.offset(x, j, level) * (buy ? 1 : -1);
      if (beyond(bar.close) > 0) return { endedAt: j, outcome: 'taken' };
      const threshold = this.sweepMinAtr * (atr[j] ?? 0) * PoolTracker.run(level);
      if (beyond(buy ? bar.high : bar.low) >= threshold && beyond(buy ? bar.high : bar.low) > 0) {
        return { endedAt: j, outcome: 'swept' };
      }
    }
    return null;
  }

  /** Level price at bar j, rounded to points (for reporting). */
  static levelAt(level: Pick<PoolLevel, 'price' | 'line'>, j: number): number {
    const { line } = level;
    if (!line) return level.price;
    const run = line.endIndex - line.startIndex;
    return Math.round(
      line.startPrice + ((line.endPrice - line.startPrice) * (j - line.startIndex)) / run,
    );
  }

  /** (x − level(j)) × run, exact in integers. */
  private static offset(x: number, j: number, level: Pick<PoolLevel, 'price' | 'line'>): number {
    const { line } = level;
    if (!line) return x - level.price;
    const run = line.endIndex - line.startIndex;
    return (x - line.startPrice) * run - (line.endPrice - line.startPrice) * (j - line.startIndex);
  }

  private static run(level: Pick<PoolLevel, 'line'>): number {
    return level.line ? level.line.endIndex - level.line.startIndex : 1;
  }
}
