import type { CandleSeries } from '../core/candle.js';
import type { StructureResult } from '../structure/types.js';
import type { PriceArea } from '../zones/types.js';
import type { PriceLocation, TradingRange } from './types.js';

/**
 * Premium / discount of a price inside a dealing range (DETECTION_RULES §6):
 * EQ = 50 %, premium above, discount below, extremes beyond `extremePct`.
 * Integer maths only: compares price × 100 with bottom × 100 + pct × height.
 */
export class PremiumDiscount {
  constructor(private readonly extremePct = 25) {}

  locate(price: number, range: PriceArea): PriceLocation {
    const height = range.top - range.bottom;
    const scaled = (price - range.bottom) * 100; // position × height, in % units
    if (scaled > (100 - this.extremePct) * height) return 'extreme-premium';
    if (scaled < this.extremePct * height) return 'extreme-discount';
    if (scaled * 2 === 100 * height) return 'equilibrium';
    return scaled * 2 > 100 * height ? 'premium' : 'discount';
  }

  /** Position in the range, 0 = low, 1 = high (for display/scoring only). */
  static position(price: number, range: PriceArea): number {
    const height = range.top - range.bottom;
    return height === 0 ? 0.5 : (price - range.bottom) / height;
  }
}

/**
 * Current dealing range: in a trend, from the protected level to the most
 * extreme price since it (bullish: protected low → highest high); when
 * ranging, the latest active significant range; otherwise none.
 */
export class DealingRange {
  static current(
    series: CandleSeries,
    structure: StructureResult,
    ranges: readonly TradingRange[],
  ): PriceArea | null {
    const protectedLevel = structure.protected;
    if (structure.trend !== 'ranging' && protectedLevel) {
      let extreme = protectedLevel.price;
      for (let i = protectedLevel.index; i < series.length; i++) {
        const bar = series.at(i);
        extreme =
          structure.trend === 'bullish' ? Math.max(extreme, bar.high) : Math.min(extreme, bar.low);
      }
      return structure.trend === 'bullish'
        ? { top: extreme, bottom: protectedLevel.price }
        : { top: protectedLevel.price, bottom: extreme };
    }
    const active = ranges.findLast((r) => r.endIndex === null);
    return active ? { top: active.top, bottom: active.bottom } : null;
  }
}
