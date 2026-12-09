import type { Direction as TradeDirection, Timeframe, TradingStyle } from '@app/shared';
import type { LiquiditySweep } from '../liquidity/types.js';
import type { BiasVote } from '../structure/bias-voter.js';
import type { StructureEvent } from '../structure/types.js';
import type { Zone } from '../zones/types.js';

export type { TradeDirection };

/** Why no signal was produced (one or more per run). */
export type RejectionCode =
  | 'NO_DATA'
  | 'NEUTRAL_BIAS'
  | 'NO_POI'
  | 'NO_TRIGGER'
  | 'NO_TARGET'
  | 'INVALID_RISK'
  | 'LOW_CONFLUENCES'
  | 'LOW_RR'
  | 'SPREAD_TOO_WIDE'
  | 'OPEN_SIGNAL';

export interface Rejection {
  code: RejectionCode;
  message: string;
}

/** Where the final take-profit comes from (DETECTION_RULES §11 step 5). */
export interface TargetLevel {
  source: 'liquidity' | 'structure';
  timeframe: Timeframe;
  /** Liquidity pool id when `source` is liquidity. */
  poolId: string | null;
  /** Points. */
  price: number;
}

/**
 * The primary scenario (with the bias): HTF/MTF POI → LTF reaction inside it
 * → LTF CHoCH/BOS → entry zone. Prices are integer points.
 */
export interface Scenario {
  direction: TradeDirection;
  bias: BiasVote;
  poiTimeframe: Timeframe;
  poi: Zone;
  entryTimeframe: Timeframe;
  /** First entry-timeframe bar that traded into the POI. */
  touchIndex: number;
  /** The LTF structure break that confirmed the reaction. */
  trigger: StructureEvent;
  /** LTF zone created by that break: entry zone. */
  entryZone: Zone;
  /** Opposite-side liquidity swept on the LTF during the reaction, if any. */
  sweep: LiquiditySweep | null;
  entry: number;
  stopLoss: number;
  target: TargetLevel;
  /** Alternative scenario: a close beyond this level (the POI's far edge) invalidates the setup. */
  invalidation: number;
}

export interface Confluence {
  code: ConfluenceCode;
  label: string;
  timeframe: Timeframe;
}

/** Confluences the engine can detect today; Wyckoff and inducement wait for the owner (SPEC §7). */
export type ConfluenceCode =
  | 'HTF_BIAS'
  | 'PREMIUM_DISCOUNT'
  | 'LIQUIDITY_SWEPT'
  | 'FVG_IN_ZONE'
  | 'LTF_CHOCH'
  | 'ZONE_FRESH'
  | 'RANGE_DEVIATION'
  | 'BB_RANGE'
  | 'FLIP_ZONE';

/**
 * Signal ready to persist (Signal table). Prices are decimal strings in the
 * symbol's digits; times are epoch ms UTC.
 */
export interface SignalCandidate {
  symbol: string;
  style: TradingStyle;
  configVersion: number;
  direction: TradeDirection;
  entryLow: string;
  entryHigh: string;
  entry: string;
  stopLoss: string;
  takeProfit1: string;
  takeProfitFinal: string;
  /** Reward ÷ risk to the final TP, rounded down to 2 decimals ("3.25"). */
  riskReward: string;
  /** POI quality 0–100. */
  score: number;
  confluences: Confluence[];
  timeframes: { bias: Timeframe[]; structure: Timeframe[]; entry: Timeframe[] };
  invalidation: string;
  /** `symbol|style|direction|entryTf|entry zone base start time` – unique per setup. */
  dedupeKey: string;
  /** Close time of the last entry-timeframe bar the signal was built on. */
  createdAtBar: number;
  expiresAt: number;
}
