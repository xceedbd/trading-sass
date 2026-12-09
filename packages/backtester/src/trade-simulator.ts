import type { PriceScale, SignalCandidate } from '@app/analysis-engine';
import { TRADE_MANAGEMENT } from '@app/shared';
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
  /** +1 BUY, −1 SELL: prices are multiplied by it so the logic is long-only. */
  sign: 1 | -1;
  entry: number;
  stopLoss: number;
  stop: number;
  tp1: number;
  tp: number;
  entryTime: number | null;
  partialAt: number | null;
}

/**
 * Follows one signal through execution bars (DETECTION_RULES §12, §14):
 * pending limit at `entry` until `expiresAt` (a limit is always filled
 * before price can close beyond the POI, so a gap fills at the entry); once
 * filled, the stop loss, TP1 (close 50 %, stop to entry) and the final
 * TP. When a bar reaches both the stop and a target, the stop is assumed
 * first (conservative); a fill bar only checks the stop. Costs (spread +
 * commission, points) are charged once per filled trade.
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
    const sign = signal.direction === 'BUY' ? 1 : -1;
    const p = (price: string): number => sign * this.scale.toPoints(price);
    const stopLoss = p(signal.stopLoss);
    this.active = {
      signal,
      signalTime,
      sign,
      entry: p(signal.entry),
      stopLoss,
      stop: stopLoss,
      tp1: p(signal.takeProfit1),
      tp: p(signal.takeProfitFinal),
      entryTime: null,
      partialAt: null,
    };
  }

  /** Applies one bar; returns the trade when it ends on this bar. */
  step(bar: ExecutionBar): BacktestTrade | null {
    const a = this.active;
    if (!a) return null;
    const high = a.sign === 1 ? bar.high : -bar.low;
    const low = a.sign === 1 ? bar.low : -bar.high;

    if (a.entryTime === null) {
      if (bar.time >= a.signal.expiresAt) return this.end('expired', a.signal.expiresAt, null);
      if (low > a.entry) return null;
      a.entryTime = bar.time;
      return low <= a.stop ? this.end('sl', bar.closeTime, a.stop) : null;
    }
    if (low <= a.stop) return this.end(a.partialAt === null ? 'sl' : 'be', bar.closeTime, a.stop);
    if (a.partialAt === null && high >= a.tp1) {
      a.partialAt = bar.closeTime;
      a.stop = a.entry;
    }
    return high >= a.tp ? this.end('tp', bar.closeTime, a.tp) : null;
  }

  /** Closes a filled trade at the last price when the data ends; drops a pending one as expired. */
  finish(lastClose: number, time: number): BacktestTrade | null {
    const a = this.active;
    if (!a) return null;
    if (a.entryTime === null) return this.end('expired', time, null);
    return this.end('end', time, a.sign * lastClose);
  }

  private end(outcome: TradeOutcome, time: number, exit: number | null): BacktestTrade {
    const a = this.active;
    if (!a) throw new Error('No active trade');
    this.active = null;
    const filled = a.entryTime !== null && exit !== null;
    const price = (directional: number): string => this.scale.toPrice(a.sign * directional);
    return {
      symbol: a.signal.symbol,
      direction: a.signal.direction,
      signal: a.signal,
      signalTime: a.signalTime,
      outcome,
      entryTime: a.entryTime,
      entry: a.signal.entry,
      stopLoss: a.signal.stopLoss,
      takeProfit1: a.signal.takeProfit1,
      takeProfit: a.signal.takeProfitFinal,
      partialAt: a.partialAt,
      exitTime: filled ? time : null,
      exitPrice: filled ? price(exit) : null,
      resultR: filled ? this.resultR(a, exit) : null,
    };
  }

  private resultR(a: Active, exit: number): number {
    const risk = a.entry - a.stopLoss;
    const part = TRADE_MANAGEMENT.partialClosePct / 100;
    const pnl =
      a.partialAt === null
        ? exit - a.entry
        : part * (a.tp1 - a.entry) + (1 - part) * (exit - a.entry);
    const net = pnl - this.costs.spreadPoints - this.costs.commissionPoints;
    return Math.round((net / risk) * 100) / 100;
  }
}
