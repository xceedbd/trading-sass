import type { Timeframe, TradingStyle } from '../enums/index.js';

/** Minutes per timeframe (MN1 uses 30 days as a nominal value for ordering only). */
export const TIMEFRAME_MINUTES: Readonly<Record<Timeframe, number>> = {
  M1: 1,
  M2: 2,
  M3: 3,
  M5: 5,
  M10: 10,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  H6: 360,
  H12: 720,
  D1: 1_440,
  W1: 10_080,
  MN1: 43_200,
};

/** Owner's HTF / MTF / LTF groups (interview answer 13). */
export const TIMEFRAME_GROUPS: Readonly<Record<'HTF' | 'MTF' | 'LTF', readonly Timeframe[]>> = {
  HTF: ['MN1', 'W1', 'D1', 'H12', 'H6'],
  MTF: ['H4', 'H1', 'M30'],
  LTF: ['M15', 'M10', 'M5', 'M3', 'M2', 'M1'],
};

export interface StyleTimeframes {
  bias: readonly Timeframe[];
  structure: readonly Timeframe[];
  entry: readonly Timeframe[];
}

/** Owner-confirmed timeframe mapping per trading style (interview answer 14). */
export const STYLE_TIMEFRAMES: Readonly<Record<TradingStyle, StyleTimeframes>> = {
  SWING: { bias: ['MN1', 'W1', 'D1'], structure: [], entry: ['H4', 'H1'] },
  DAY: { bias: ['D1', 'H12', 'H6'], structure: ['H1', 'M30'], entry: ['M15', 'M5'] },
  SCALP: { bias: ['H6', 'H4'], structure: ['M30'], entry: ['M5', 'M3', 'M2', 'M1'] },
};

/** Owner rules that must not change without approval (CLAUDE.md §7). */
export const SIGNAL_RULES = { minConfluences: 3, minRiskReward: 3 } as const;
export const TRADE_MANAGEMENT = {
  partialCloseAtR: 2,
  partialClosePct: 50,
  moveSlToEntry: true,
} as const;

/** Limits for user-set risk (validated in DTOs). */
export const RISK_LIMITS = {
  minRiskPercent: 0.1,
  maxRiskPercent: 10,
  minDailyLossPercent: 0.5,
  maxDailyLossPercent: 50,
  maxOpenTrades: 50,
} as const;
