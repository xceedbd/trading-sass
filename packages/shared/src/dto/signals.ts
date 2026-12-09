import type { Direction, SignalStatus, TradingStyle } from '../enums/index.js';

/** Socket.IO events the API sends to signed-in users (F-032). */
export const LIVE_EVENTS = {
  /** Payload: `SignalAlertDto`. Only users entitled to the pair and style receive it. */
  SIGNAL_CREATED: 'signal.created',
} as const;
export type LiveEventName = (typeof LIVE_EVENTS)[keyof typeof LIVE_EVENTS];

/** A new signal as pushed live and shown in alerts. Prices are decimal strings. */
export interface SignalAlertDto {
  id: string;
  symbol: string;
  digits: number;
  style: TradingStyle;
  direction: Direction;
  status: SignalStatus;
  entryLow: string;
  entryHigh: string;
  entry: string;
  stopLoss: string;
  takeProfit1: string;
  takeProfitFinal: string;
  riskReward: string;
  confluenceCount: number;
  expiresAt: string;
  createdAt: string;
}

export interface SignalConfluenceDto {
  code: string;
  label: string;
  timeframe: string;
}

/** Extra levels drawn on the signal chart (from the engine's snapshot; null when absent). */
export interface SignalOverlaysDto {
  /** Higher-timeframe point of interest the entry reacted from. */
  poi: { kind: string; timeframe: string; top: string; bottom: string } | null;
  /** Liquidity pool or structure level the final TP aims at. */
  target: { source: string; timeframe: string; price: string } | null;
}

/** Signal page (FR-18, FR-21, FR-22). */
export interface SignalDetailDto extends SignalAlertDto {
  score: number;
  confluences: SignalConfluenceDto[];
  timeframes: { bias: string[]; structure: string[]; entry: string[] };
  /** Timeframe of the chart candles. */
  chartTimeframe: string;
  explanation: string | null;
  triggeredAt: string | null;
  closedAt: string | null;
  resultR: string | null;
  overlays: SignalOverlaysDto;
}

export interface SignalCandleDto {
  /** Open time, seconds since epoch (Lightweight Charts format). */
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
}

/** Results of the closed signals a user can see (FR-22). */
export interface SignalStatsDto {
  total: number;
  open: number;
  closed: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** Wins / (wins + losses), 0..100 with one decimal; null with no decided signal. */
  winRate: string | null;
  totalR: string;
  averageR: string | null;
}
