import { TRADE_MANAGEMENT } from '@app/shared';
import type { TradeDirection } from './types.js';

/** Lifecycle states (Signal.status); the last four are final. */
export type LifecycleStatus =
  'PENDING' | 'TRIGGERED' | 'TP1_HIT' | 'TP_HIT' | 'SL_HIT' | 'BREAKEVEN' | 'EXPIRED';

/** A signal's levels in points (`PriceScale`). */
export interface LifecycleLevels {
  direction: TradeDirection;
  entry: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit: number;
  /** Epoch ms: a pending signal whose entry isn't hit before this expires. */
  expiresAt: number;
}

export interface LifecycleState {
  status: LifecycleStatus;
  /** Open time of the bar that filled the entry. */
  triggeredAt: number | null;
  /** Close time of the bar that reached TP1. */
  tp1At: number | null;
  closedAt: number | null;
  /** Points; the level the rest of the position closed at. */
  exitPrice: number | null;
}

/** One closed bar in points; `time` = open, `closeTime` = close. */
export interface LifecycleBar {
  time: number;
  closeTime: number;
  high: number;
  low: number;
}

const OPEN: ReadonlySet<LifecycleStatus> = new Set(['PENDING', 'TRIGGERED', 'TP1_HIT']);

/**
 * Signal lifecycle from price (SPEC FR-22, DETECTION_RULES §12), shared by
 * live tracking and the backtester: PENDING → TRIGGERED (entry touched) →
 * TP1_HIT (50 % closed, stop to entry) → TP_HIT / BREAKEVEN, or SL_HIT;
 * PENDING → EXPIRED at `expiresAt`. When a bar reaches the stop and a
 * target, the stop wins; the fill bar only checks the stop. Pure: the same
 * bars always give the same states.
 */
export class SignalLifecycle {
  static initial(): LifecycleState {
    return { status: 'PENDING', triggeredAt: null, tp1At: null, closedAt: null, exitPrice: null };
  }

  static isOpen(status: LifecycleStatus): boolean {
    return OPEN.has(status);
  }

  static step(levels: LifecycleLevels, state: LifecycleState, bar: LifecycleBar): LifecycleState {
    if (!SignalLifecycle.isOpen(state.status)) return state;
    const sign = levels.direction === 'BUY' ? 1 : -1;
    // Long-only view: prices × sign, so a SELL's high is −low.
    const high = sign === 1 ? bar.high : -bar.low;
    const low = sign === 1 ? bar.low : -bar.high;
    const entry = sign * levels.entry;
    const close = (status: LifecycleStatus, level: number): LifecycleState => ({
      ...state,
      status,
      closedAt: bar.closeTime,
      exitPrice: level,
    });

    if (state.status === 'PENDING') {
      if (bar.time >= levels.expiresAt) {
        return { ...state, status: 'EXPIRED', closedAt: levels.expiresAt };
      }
      if (low > entry) return state;
      const triggered: LifecycleState = { ...state, status: 'TRIGGERED', triggeredAt: bar.time };
      return low <= sign * levels.stopLoss
        ? { ...triggered, status: 'SL_HIT', closedAt: bar.closeTime, exitPrice: levels.stopLoss }
        : triggered;
    }
    const partial = state.status === 'TP1_HIT';
    const stop = partial ? entry : sign * levels.stopLoss;
    if (low <= stop) return close(partial ? 'BREAKEVEN' : 'SL_HIT', sign * stop);
    let next = state;
    if (!partial && high >= sign * levels.takeProfit1) {
      next = { ...state, status: 'TP1_HIT', tp1At: bar.closeTime };
    }
    return high >= sign * levels.takeProfit
      ? { ...next, status: 'TP_HIT', closedAt: bar.closeTime, exitPrice: levels.takeProfit }
      : next;
  }

  /**
   * Result in R of a filled signal closed at `exit` (points), after
   * `costPoints` (spread + commission) charged once: 50 % at TP1 when it was
   * reached, the rest at `exit`. Rounded to 2 decimals; null if never filled.
   */
  static resultR(
    levels: LifecycleLevels,
    state: LifecycleState,
    exit: number,
    costPoints = 0,
  ): number | null {
    if (state.triggeredAt === null) return null;
    const sign = levels.direction === 'BUY' ? 1 : -1;
    const risk = sign * (levels.entry - levels.stopLoss);
    const part = TRADE_MANAGEMENT.partialClosePct / 100;
    const move = (to: number): number => sign * (to - levels.entry);
    const pnl =
      state.tp1At === null ? move(exit) : part * move(levels.takeProfit1) + (1 - part) * move(exit);
    return Math.round(((pnl - costPoints) / risk) * 100) / 100;
  }
}
