import type { Direction } from '../structure/types.js';

export type ZoneKind = 'demand' | 'supply';
export type ZoneOrigin =
  'pivot-single' | 'pivot-multi' | 'range' | 'internal-range' | 'fvg' | 'breaker';
export type ZoneStatus = 'fresh' | 'tested' | 'mitigated' | 'invalid';
/** Extreme = origin of the current leg; decisional = caused the latest BOS. */
export type ZoneRole = 'extreme' | 'decisional';

/** A price area in points; `top` ≥ `bottom`. */
export interface PriceArea {
  top: number;
  bottom: number;
}

export interface Fvg extends PriceArea {
  kind: ZoneKind;
  /** Middle bar of the 3-candle pattern. */
  index: number;
  /** Bar at whose close the gap exists (index + 1). */
  createdAt: number;
  /** First bar that traded through the fill level, or null. */
  filledAt: number | null;
}

export interface Zone extends PriceArea {
  /** Deterministic: `<origin>:<kind>:<baseStart>-<baseEnd>`. */
  id: string;
  kind: ZoneKind;
  origin: ZoneOrigin;
  baseStart: number;
  baseEnd: number;
  /** Bar at whose close the zone is known (no look-ahead before it). */
  createdAt: number;
  /** Index of the structure event (BOS/CHoCH) the zone produced, if any. */
  eventIndex: number | null;
  /** The impulse that left the zone created an FVG. */
  leftFvg: boolean;
  status: ZoneStatus;
  /** Separate touches after creation. */
  tests: number;
  /** Bar that invalidated the zone (close through), if any. */
  invalidatedAt: number | null;
  /** For breakers: id of the zone that flipped. */
  flippedFrom: string | null;
  role: ZoneRole | null;
  /** 0–100 quality score (DETECTION_RULES §3). */
  score: number;
  /** Fresh or tested ≤ maxTests, and not invalid/mitigated. */
  isPoi: boolean;
}

/** A consolidation range supplied by the RangeDetector (F-023). */
export interface RangeInput extends PriceArea {
  startIndex: number;
  endIndex: number;
}

/** A liquidity sweep supplied by the LiquidityDetector (F-022). */
export interface SweepInput {
  index: number;
  /** `down` = sell-side swept (good for demand), `up` = buy-side swept. */
  direction: Direction;
}

export const zoneKindFor = (direction: Direction): ZoneKind =>
  direction === 'up' ? 'demand' : 'supply';
