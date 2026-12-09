import type { CandleSeries } from '../core/candle.js';
import type { LiquidityParams } from '../config/liquidity-config.js';
import type { SwingPoint } from '../structure/types.js';
import type { LineAnchors } from './types.js';

export interface Trendline {
  side: 'buy' | 'sell';
  /** The first `trendlineMinTouches` swings: they define the line. */
  anchors: SwingPoint[];
  /** Anchors plus later swings that touched the same line. */
  swings: SwingPoint[];
  line: LineAnchors;
  /** Confirmation bar of the last anchor (the line is known from here). */
  createdAt: number;
}

/**
 * Trendline liquidity (DETECTION_RULES §5), built left to right so it never
 * repaints:
 * - `trendlineMinTouches` consecutive swing lows on a rising line (highs on
 *   a falling line), the line through the first and last of them, every
 *   middle swing within `trendlineMaxDevAtr × ATR`, no close beyond the line
 *   by more than that between them;
 * - later swings of the same kind within tolerance extend it (more touches);
 *   the first one that does not, or a close through the line, ends it and the
 *   search continues from that swing.
 */
export class TrendlineFinder {
  constructor(private readonly params: LiquidityParams) {}

  find(
    series: CandleSeries,
    atr: readonly (number | null)[],
    swings: readonly SwingPoint[],
  ): Trendline[] {
    const lines: Trendline[] = [];
    const min = this.params.trendlineMinTouches;
    for (const kind of ['low', 'high'] as const) {
      const points = swings.filter((s) => s.kind === kind);
      let i = 0;
      while (i + min - 1 < points.length) {
        const anchors = points.slice(i, i + min);
        const first = anchors[0];
        const last = anchors.at(-1);
        if (!first || !last || !this.rightSlope(first, last)) {
          i++;
          continue;
        }
        const line: LineAnchors = {
          startIndex: first.index,
          startPrice: first.price,
          endIndex: last.index,
          endPrice: last.price,
        };
        const tolerance = this.params.trendlineMaxDevAtr * (atr[last.index] ?? 0);
        const onLine = (p: SwingPoint, from: number): boolean =>
          TrendlineFinder.near(line, p, tolerance) &&
          TrendlineFinder.closesRespect(series, line, from, p.index, tolerance, kind);
        if (!anchors.slice(1).every((p, k) => onLine(p, anchors[k]?.index ?? p.index))) {
          i++;
          continue;
        }
        const members = [...anchors];
        let e = i + min;
        for (; e < points.length; e++) {
          const p = points[e];
          const prev = members.at(-1);
          if (!p || !prev || !onLine(p, prev.index)) break;
          members.push(p);
        }
        lines.push({
          side: kind === 'low' ? 'sell' : 'buy',
          anchors,
          swings: members,
          line,
          createdAt: last.confirmedAt,
        });
        i = e;
      }
    }
    return lines.sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Lows must rise, highs must fall (flat lines are equal highs/lows). */
  private rightSlope(first: SwingPoint, last: SwingPoint): boolean {
    return first.kind === 'low' ? last.price > first.price : last.price < first.price;
  }

  /** (x − line(j)) × run, exact in integers. */
  private static offset(line: LineAnchors, x: number, j: number): number {
    const run = line.endIndex - line.startIndex;
    return (x - line.startPrice) * run - (line.endPrice - line.startPrice) * (j - line.startIndex);
  }

  private static near(line: LineAnchors, p: SwingPoint, tolerance: number): boolean {
    return (
      Math.abs(TrendlineFinder.offset(line, p.price, p.index)) <=
      tolerance * (line.endIndex - line.startIndex)
    );
  }

  /** No close beyond the line (below for lows, above for highs) by more than tolerance in [from, to]. */
  private static closesRespect(
    series: CandleSeries,
    line: LineAnchors,
    from: number,
    to: number,
    tolerance: number,
    kind: SwingPoint['kind'],
  ): boolean {
    const limit = tolerance * (line.endIndex - line.startIndex);
    for (let j = from; j <= to; j++) {
      const off = TrendlineFinder.offset(line, series.at(j).close, j);
      if (kind === 'low' ? off < -limit : off > limit) return false;
    }
    return true;
  }
}
