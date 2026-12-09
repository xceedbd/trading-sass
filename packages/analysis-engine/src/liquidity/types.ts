import type { Direction } from '../structure/types.js';

/** Buy-side liquidity rests above highs, sell-side below lows. */
export type LiquiditySide = 'buy' | 'sell';
export type LiquidityType = 'swing' | 'equal' | 'trendline';
export type LiquidityOutcome = 'swept' | 'taken';

/** A straight line through swing points (bar index → price in points). */
export interface LineAnchors {
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
}

export interface LiquidityPool {
  /** Deterministic: `<type>:<side>:<first swing index>-<last swing index>`. */
  id: string;
  side: LiquiditySide;
  type: LiquidityType;
  /** Level in points (for trendlines: projected to the last bar of the series). */
  price: number;
  line: LineAnchors | null;
  /** Bar indexes of the swings that form the pool. */
  swingIndexes: readonly number[];
  touches: number;
  /** Bar at whose close the pool exists. */
  createdAt: number;
  /** First bar that swept (wick through + close back) or took (closed through) it. */
  endedAt: number | null;
  outcome: LiquidityOutcome | null;
}

/** A sweep (§4): `direction` is where price poked — `up` = buy-side swept. */
export interface LiquiditySweep {
  index: number;
  direction: Direction;
  poolId: string;
  /** Level at the sweep bar, rounded to points. */
  level: number;
}

export interface LiquidityMapEntry {
  poolId: string;
  side: LiquiditySide;
  price: number;
  /** touches × timeframe weight. */
  weight: number;
}
