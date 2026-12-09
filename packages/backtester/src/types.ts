import type { SignalCandidate } from '@app/analysis-engine';
import type { Direction, Timeframe } from '@app/shared';

/** How a simulated signal ended. */
export type TradeOutcome =
  | 'tp' // final target hit
  | 'sl' // original stop loss hit
  | 'be' // stopped at entry after TP1
  | 'end' // still open when the data ended (closed at the last price)
  | 'expired'; // entry never hit before expiresAt

/** Costs per trade, in points (charged once, on the full position). */
export interface CostModel {
  spreadPoints: number;
  commissionPoints: number;
}

/** One simulated signal; prices are decimal strings, times epoch ms UTC. */
export interface BacktestTrade {
  symbol: string;
  direction: Direction;
  signal: SignalCandidate;
  /** Close time of the bar that produced the signal. */
  signalTime: number;
  outcome: TradeOutcome;
  /** null when the entry was never filled (expired). */
  entryTime: number | null;
  entry: string;
  stopLoss: string;
  takeProfit1: string;
  takeProfit: string;
  /** TP1 reached: 50 % closed, stop moved to entry. */
  partialAt: number | null;
  exitTime: number | null;
  /** Price the remaining position closed at. */
  exitPrice: string | null;
  /** Net result in R (after costs), 2 decimals; null when never filled. */
  resultR: number | null;
}

export interface BacktestMetrics {
  signals: number;
  /** Filled signals. */
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** wins ÷ trades, 0–1 (4 decimals). */
  winRate: number;
  /** Average result per trade in R = expectancy. */
  expectancyR: number;
  totalR: number;
  /** Gross won R ÷ gross lost R; null without losses. */
  profitFactor: number | null;
  /** Largest peak-to-trough fall of cumulative R. */
  maxDrawdownR: number;
  /** Average planned reward ÷ risk of the filled signals. */
  avgPlannedRR: number;
  tradesPerMonth: number;
  byOutcome: Record<TradeOutcome, number>;
}

export interface BacktestOptions {
  /** Evaluation window [from, to), epoch ms. Bars before `from` are history only. */
  from: number;
  to: number;
  /** Bars per timeframe given to the engine at each step (same as live analysis). */
  lookbackBars?: number;
  costs?: Partial<CostModel>;
  /** Execution candles (M1 ideally); default: the finest entry timeframe provided. */
  executionTimeframe?: Timeframe;
}
