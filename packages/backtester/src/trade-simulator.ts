import {
  SignalLifecycle,
  type LifecycleLevels,
  type LifecycleState,
  type LifecycleStatus,
  type PriceScale,
  type SignalCandidate,
} from '@app/analysis-engine';
import type { BacktestTrade, CostModel, TradeOutcome } from './types.js';

/** An execution bar in points; `time` = open, `closeTime` = close. */
export interface ExecutionBar {
  time: number;
  closeTime: number;
  high: number;
  low: number;
  close: number;
}

interface Active {
  signal: SignalCandidate;
  signalTime: number;
  levels: LifecycleLevels;
  state: LifecycleState;
}

const OUTCOME: Partial<Record<LifecycleStatus, TradeOutcome>> = {
  TP_HIT: 'tp',
  SL_HIT: 'sl',
  BREAKEVEN: 'be',
  EXPIRED: 'expired',
};

/**
 * Follows one signal through execution bars with the engine's
 * `SignalLifecycle` (the same state machine live tracking uses): pending
 * limit at `entry` until `expiresAt` (a gap fills at the entry), then the
 * stop loss, TP1 (close 50 %, stop to entry) and the final TP; the stop wins
 * when a bar reaches both. Costs (spread + commission, points) are charged
 * once per filled trade.
 */
export class TradeSimulator {
  private active: Active | null = null;

  constructor(
    private readonly scale: PriceScale,
    private readonly costs: CostModel,
  ) {}

  get busy(): boolean {
    return this.active !== null;
  }

  open(signal: SignalCandidate, signalTime: number): void {
    const p = (price: string): number => this.scale.toPoints(price);
    this.active = {
      signal,
      signalTime,
      levels: {
        direction: signal.direction,
        entry: p(signal.entry),
        stopLoss: p(signal.stopLoss),
        takeProfit1: p(signal.takeProfit1),
        takeProfit: p(signal.takeProfitFinal),
        expiresAt: signal.expiresAt,
      },
      state: SignalLifecycle.initial(),
    };
  }

  /** Applies one bar; returns the trade when it ends on this bar. */
  step(bar: ExecutionBar): BacktestTrade | null {
    const a = this.active;
    if (!a) return null;
    a.state = SignalLifecycle.step(a.levels, a.state, bar);
    const outcome = OUTCOME[a.state.status];
    return outcome ? this.end(outcome, a.state.closedAt ?? bar.closeTime, a.state.exitPrice) : null;
  }

  /** Closes a filled trade at the last price when the data ends; drops a pending one as expired. */
  finish(lastClose: number, time: number): BacktestTrade | null {
    const a = this.active;
    if (!a) return null;
    if (a.state.triggeredAt === null) return this.end('expired', time, null);
    return this.end('end', time, lastClose);
  }

  private end(outcome: TradeOutcome, time: number, exit: number | null): BacktestTrade {
    const a = this.active;
    if (!a) throw new Error('No active trade');
    this.active = null;
    const filled = a.state.triggeredAt !== null && exit !== null;
    const cost = this.costs.spreadPoints + this.costs.commissionPoints;
    return {
      symbol: a.signal.symbol,
      direction: a.signal.direction,
      signal: a.signal,
      signalTime: a.signalTime,
      outcome,
      entryTime: a.state.triggeredAt,
      entry: a.signal.entry,
      stopLoss: a.signal.stopLoss,
      takeProfit1: a.signal.takeProfit1,
      takeProfit: a.signal.takeProfitFinal,
      partialAt: a.state.tp1At,
      exitTime: filled ? time : null,
      exitPrice: filled ? this.scale.toPrice(exit) : null,
      resultR: filled ? SignalLifecycle.resultR(a.levels, a.state, exit, cost) : null,
    };
  }
}
