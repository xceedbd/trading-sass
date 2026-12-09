import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { EngineError } from '../core/errors.js';
import type { SwingKind, SwingLabel, SwingPoint } from './types.js';

export interface SwingDetectorParams {
  /** Fractal size: bar is the extreme of bars i-n … i+n. */
  n: number;
  /** Required move away from the swing, in ATRs. 0 disables the filter. */
  minSwingAtr: number;
}

export interface SwingDetectorInput {
  series: CandleSeries;
  /** ATR per bar in points (from `AtrIndicator`); null during warm-up. */
  atr: readonly (number | null)[];
  /** Only swings at or after this bar index are returned (internal structure). Default 0. */
  fromIndex?: number;
}

/**
 * Fractal swing highs/lows (DETECTION_RULES §1).
 *
 * - Swing high at i: `high[i]` is strictly above the highs of bars i-n … i-1
 *   and at least the highs of i+1 … i+n (a flat top keeps the first bar).
 * - Confirmed after n bars to the right; never repaints.
 * - Significance: kept only once price moves ≥ `minSwingAtr × ATR[i]` away
 *   from the swing before trading beyond it. `confirmedAt` is the bar where
 *   both the fractal and the significance condition are met. Swings with no
 *   ATR yet (warm-up) are skipped when the filter is on.
 */
export class SwingDetector implements IDetector<SwingDetectorInput, SwingPoint[]> {
  readonly name = 'SwingDetector';

  constructor(private readonly params: SwingDetectorParams) {
    if (!Number.isInteger(params.n) || params.n < 1) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `Swing n must be a positive integer, got ${String(params.n)}`,
      );
    }
    if (!(params.minSwingAtr >= 0)) {
      throw new EngineError('ENGINE_INVALID_CONFIG', 'minSwingAtr must be ≥ 0');
    }
  }

  detect({ series, atr, fromIndex = 0 }: SwingDetectorInput): SwingPoint[] {
    const swings: SwingPoint[] = [];
    const { n } = this.params;
    for (let i = Math.max(fromIndex, n); i < series.length - n; i++) {
      for (const kind of ['high', 'low'] as const) {
        if (!this.isFractal(series, i, kind)) continue;
        const confirmedAt = this.significantAt(series, atr, i, kind);
        if (confirmedAt === null) continue;
        const bar = series.at(i);
        swings.push({
          kind,
          index: i,
          time: bar.time,
          price: kind === 'high' ? bar.high : bar.low,
          confirmedAt,
          label: null,
        });
      }
    }
    return SwingDetector.label(swings);
  }

  private isFractal(series: CandleSeries, i: number, kind: SwingKind): boolean {
    const value = (j: number): number => (kind === 'high' ? series.at(j).high : -series.at(j).low);
    const pivot = value(i);
    for (let k = 1; k <= this.params.n; k++) {
      if (value(i - k) >= pivot) return false;
      if (value(i + k) > pivot) return false;
    }
    return true;
  }

  /** First bar ≥ i+n where the move away from the swing reached the threshold, or null. */
  private significantAt(
    series: CandleSeries,
    atr: readonly (number | null)[],
    i: number,
    kind: SwingKind,
  ): number | null {
    const earliest = i + this.params.n;
    if (this.params.minSwingAtr === 0) return earliest;
    const atrAtSwing = atr[i];
    if (atrAtSwing === null || atrAtSwing === undefined) return null;
    const threshold = this.params.minSwingAtr * atrAtSwing;
    const swingPrice = kind === 'high' ? series.at(i).high : series.at(i).low;
    let excursion = 0;
    for (let j = i + 1; j < series.length; j++) {
      const bar = series.at(j);
      if (kind === 'high' ? bar.high > swingPrice : bar.low < swingPrice) return null;
      excursion = Math.max(
        excursion,
        kind === 'high' ? swingPrice - bar.low : bar.high - swingPrice,
      );
      if (j >= earliest && excursion >= threshold) return j;
    }
    return null;
  }

  /** Labels each swing against the previous swing of the same kind (by bar index). */
  private static label(swings: SwingPoint[]): SwingPoint[] {
    const sorted = [...swings].sort((a, b) => a.index - b.index || (a.kind === 'high' ? -1 : 1));
    const last: Partial<Record<SwingKind, SwingPoint>> = {};
    return sorted.map((swing) => {
      const previous = last[swing.kind];
      const labelled: SwingPoint = {
        ...swing,
        label: previous ? SwingDetector.compare(swing, previous) : null,
      };
      last[swing.kind] = labelled;
      return labelled;
    });
  }

  private static compare(swing: SwingPoint, previous: SwingPoint): SwingLabel {
    if (swing.kind === 'high') {
      if (swing.price > previous.price) return 'HH';
      return swing.price < previous.price ? 'LH' : 'EH';
    }
    if (swing.price > previous.price) return 'HL';
    return swing.price < previous.price ? 'LL' : 'EL';
  }
}
