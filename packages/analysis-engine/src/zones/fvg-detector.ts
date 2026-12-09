import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import type { Fvg } from './types.js';

export interface FvgDetectorParams {
  minAtr: number;
  fillPct: 50 | 100;
}

export interface FvgDetectorInput {
  series: CandleSeries;
  atr: readonly (number | null)[];
}

/**
 * Fair value gaps (DETECTION_RULES §3): bullish when `low[i+1] > high[i-1]`
 * (gap = high[i-1] … low[i+1]); bearish mirrors it. Kept when the gap is
 * ≥ `minAtr × ATR[i+1]` (no ATR yet ⇒ skipped unless minAtr is 0). Filled
 * when a later bar trades through `fillPct` of the gap.
 */
export class FvgDetector implements IDetector<FvgDetectorInput, Fvg[]> {
  readonly name = 'FvgDetector';

  constructor(private readonly params: FvgDetectorParams = { minAtr: 0.2, fillPct: 50 }) {}

  detect({ series, atr }: FvgDetectorInput): Fvg[] {
    const gaps: Fvg[] = [];
    for (let i = 1; i < series.length - 1; i++) {
      const before = series.at(i - 1);
      const after = series.at(i + 1);
      const gap: Omit<Fvg, 'filledAt'> | null =
        after.low > before.high
          ? { kind: 'demand', index: i, createdAt: i + 1, bottom: before.high, top: after.low }
          : after.high < before.low
            ? { kind: 'supply', index: i, createdAt: i + 1, bottom: after.high, top: before.low }
            : null;
      if (!gap || !this.bigEnough(gap.top - gap.bottom, atr[i + 1] ?? null)) continue;
      gaps.push({ ...gap, filledAt: this.filledAt(series, gap) });
    }
    return gaps;
  }

  private bigEnough(size: number, atr: number | null): boolean {
    if (this.params.minAtr === 0) return true;
    return atr !== null && size >= this.params.minAtr * atr;
  }

  private filledAt(series: CandleSeries, gap: Omit<Fvg, 'filledAt'>): number | null {
    const size = gap.top - gap.bottom;
    const reach = (size * this.params.fillPct) / 100;
    for (let j = gap.createdAt + 1; j < series.length; j++) {
      const bar = series.at(j);
      if (gap.kind === 'demand' ? gap.top - bar.low >= reach : bar.high - gap.bottom >= reach)
        return j;
    }
    return null;
  }
}
