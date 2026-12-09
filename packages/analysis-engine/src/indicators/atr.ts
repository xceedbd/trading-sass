import type { CandleSeries } from '../core/candle.js';
import { EngineError } from '../core/errors.js';
import type { IDetector } from '../core/detector.js';

/**
 * Average True Range in points, Wilder smoothing. `values[i]` is the ATR as of
 * the close of bar `i`, or `null` during the first `period - 1` bars (warm-up).
 */
export class AtrIndicator implements IDetector<CandleSeries, readonly (number | null)[]> {
  readonly name = 'ATR';

  constructor(private readonly period = 14) {
    if (!Number.isInteger(period) || period < 1) {
      throw new EngineError(
        'ENGINE_INVALID_CONFIG',
        `ATR period must be a positive integer, got ${String(period)}`,
      );
    }
  }

  detect(series: CandleSeries): readonly (number | null)[] {
    const values: (number | null)[] = [];
    let atr = 0;
    let sum = 0;
    series.bars.forEach((bar, i) => {
      const prevClose = i === 0 ? undefined : series.at(i - 1).close;
      const tr =
        prevClose === undefined
          ? bar.high - bar.low
          : Math.max(
              bar.high - bar.low,
              Math.abs(bar.high - prevClose),
              Math.abs(bar.low - prevClose),
            );
      if (i < this.period) {
        sum += tr;
        if (i === this.period - 1) atr = sum / this.period;
        values.push(i === this.period - 1 ? atr : null);
        return;
      }
      atr = (atr * (this.period - 1) + tr) / this.period;
      values.push(atr);
    });
    return values;
  }
}
