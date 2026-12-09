import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { RangeConfig } from '../config/range-config.js';
import type { BollingerBar, BollingerSignal } from './types.js';

export interface BollingerRangeResult {
  /** Per bar; null during warm-up (first period − 1 bars). */
  bands: (BollingerBar | null)[];
  signals: BollingerSignal[];
}

/**
 * Bollinger Band range (DETECTION_RULES §7): BB(period, stdDev) on closes.
 * A bar is in a "ranging" regime when its band width is in the lowest
 * `regimePercentile` % of the last `regimeLookback` widths. Signal: a close
 * outside a band, then a close back inside within `reentryMaxCandles`, when
 * the bar before the close outside was in a ranging regime ⇒ mean reversion
 * toward the middle band (a confluence only).
 * Band values are floats in points: indicator thresholds, never prices.
 */
export class BollingerRangeDetector implements IDetector<CandleSeries, BollingerRangeResult> {
  readonly name = 'BollingerRangeDetector';

  constructor(private readonly config: RangeConfig = RangeConfig.defaults()) {}

  detect(series: CandleSeries): BollingerRangeResult {
    const { period, stdDev, regimeLookback, regimePercentile, reentryMaxCandles } =
      this.config.params.bollinger;
    const bands: (BollingerBar | null)[] = [];
    const widths: number[] = [];
    for (let i = 0; i < series.length; i++) {
      if (i < period - 1) {
        bands.push(null);
        continue;
      }
      let sum = 0;
      for (let k = i - period + 1; k <= i; k++) sum += series.at(k).close;
      const middle = sum / period;
      let squares = 0;
      for (let k = i - period + 1; k <= i; k++) squares += (series.at(k).close - middle) ** 2;
      const deviation = Math.sqrt(squares / period);
      const upper = middle + stdDev * deviation;
      const lower = middle - stdDev * deviation;
      const width = middle === 0 ? 0 : (upper - lower) / middle;
      widths.push(width);
      const window = widths.slice(-regimeLookback);
      const below = window.filter((w) => w < width).length;
      const ranging =
        window.length >= Math.min(regimeLookback, 10) &&
        (below / window.length) * 100 < regimePercentile;
      bands.push({ middle, upper, lower, width, ranging });
    }
    return { bands, signals: this.signals(series, bands, reentryMaxCandles) };
  }

  private signals(
    series: CandleSeries,
    bands: readonly (BollingerBar | null)[],
    maxCandles: number,
  ): BollingerSignal[] {
    const signals: BollingerSignal[] = [];
    for (let i = 0; i < series.length; i++) {
      const band = bands[i];
      if (!band) continue;
      const close = series.at(i).close;
      const side = close > band.upper ? 'above' : close < band.lower ? 'below' : null;
      // The regime is judged on the bar before the spike (the spike itself widens the bands).
      if (!side || bands[i - 1]?.ranging !== true) continue;
      for (let m = i + 1; m <= Math.min(i + maxCandles, series.length - 1); m++) {
        const back = bands[m];
        if (!back) break;
        const c = series.at(m).close;
        if (side === 'above' ? c > back.upper : c < back.lower) continue;
        signals.push({ index: m, direction: side === 'above' ? 'down' : 'up', outsideIndex: i });
        break;
      }
    }
    return signals.filter((s, k, all) => all.findIndex((o) => o.index === s.index) === k);
  }
}
