import type { Direction } from '../structure/types.js';

export interface RangeDeviation {
  /** `down` = traded below the range low, `up` = above the high. */
  side: Direction;
  /** First bar outside (wick or close). */
  startIndex: number;
  /** Bar that closed back inside. */
  endIndex: number;
  /** Furthest price outside, in points. */
  extreme: number;
}

export interface TradingRange {
  /** `range:<startIndex>-<createdAt>`. */
  id: string;
  top: number;
  bottom: number;
  /** First bar of the window that formed the range. */
  startIndex: number;
  /** Bar at whose close the range is known. */
  createdAt: number;
  /** Last bar that belonged to the range (breakout bar − 1); null while active. */
  endIndex: number | null;
  breakout: { index: number; direction: Direction } | null;
  deviations: RangeDeviation[];
  topTouches: number;
  bottomTouches: number;
}

export type PriceLocation =
  'extreme-premium' | 'premium' | 'equilibrium' | 'discount' | 'extreme-discount';

export interface BollingerBar {
  middle: number;
  upper: number;
  lower: number;
  /** (upper − lower) / middle. */
  width: number;
  /** Width in the lowest `regimePercentile` % of the lookback ⇒ ranging regime. */
  ranging: boolean;
}

export interface BollingerSignal {
  /** Bar that closed back inside. */
  index: number;
  /** Mean reversion direction: `up` after closing back above the lower band. */
  direction: Direction;
  /** Bar that closed outside. */
  outsideIndex: number;
}
