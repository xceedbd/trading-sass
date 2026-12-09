import type { CandleSeries } from '../core/candle.js';
import type { LiquidityParams } from '../config/liquidity-config.js';
import type { SwingPoint } from '../structure/types.js';

export interface EqualLevelGroup {
  side: 'buy' | 'sell';
  swings: SwingPoint[];
  /** Highest high (buy-side) / lowest low (sell-side) of the group. */
  price: number;
  /** Confirmation bar of the second swing: when the highs/lows become "equal". */
  createdAt: number;
}

/**
 * Equal highs / lows (DETECTION_RULES §5): ≥ 2 swing highs (lows) within
 * `max(eqToleranceAtr × ATR, eqTolerancePoints)` of each other, with no
 * candle trading beyond the level between them (still unswept). The level is
 * fixed when the pair forms; later equal swings add touches.
 */
export class EqualLevelsFinder {
  constructor(private readonly params: LiquidityParams) {}

  find(
    series: CandleSeries,
    atr: readonly (number | null)[],
    swings: readonly SwingPoint[],
  ): EqualLevelGroup[] {
    const groups: EqualLevelGroup[] = [];
    for (const kind of ['high', 'low'] as const) {
      const open: EqualLevelGroup[] = [];
      for (const swing of swings.filter((s) => s.kind === kind)) {
        const tolerance = Math.max(
          this.params.eqToleranceAtr * (atr[swing.index] ?? 0),
          this.params.eqTolerancePoints,
        );
        const group = open.findLast((g) => this.joins(series, g, swing, tolerance));
        if (group) {
          if (group.swings.length === 1) {
            // Level is fixed when the pair forms; later swings only add touches.
            group.price =
              kind === 'high'
                ? Math.max(group.price, swing.price)
                : Math.min(group.price, swing.price);
            group.createdAt = swing.confirmedAt;
            groups.push(group);
          }
          group.swings.push(swing);
        } else {
          open.push({
            side: kind === 'high' ? 'buy' : 'sell',
            swings: [swing],
            price: swing.price,
            createdAt: swing.confirmedAt,
          });
        }
      }
    }
    return groups.sort((a, b) => a.createdAt - b.createdAt);
  }

  /**
   * A swing joins a group when it is within tolerance, does not itself trade
   * beyond a formed group's level, and no candle traded beyond the level
   * since the group's last swing (the liquidity is still resting).
   */
  private joins(
    series: CandleSeries,
    group: EqualLevelGroup,
    swing: SwingPoint,
    tolerance: number,
  ): boolean {
    const buy = group.side === 'buy';
    if (Math.abs(group.price - swing.price) > tolerance) return false;
    if (group.swings.length >= 2 && (buy ? swing.price > group.price : swing.price < group.price))
      return false;
    const last = group.swings.at(-1);
    if (!last) return false;
    const pairLevel = buy ? Math.max(group.price, swing.price) : Math.min(group.price, swing.price);
    const level = group.swings.length >= 2 ? group.price : pairLevel;
    for (let j = last.index + 1; j < swing.index; j++) {
      const bar = series.at(j);
      if (buy ? bar.high > level : bar.low < level) return false;
    }
    return true;
  }
}
