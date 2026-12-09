import {
  PriceScale,
  SignalLifecycle,
  type LifecycleBar,
  type LifecycleLevels,
  type LifecycleState,
  type LifecycleStatus,
} from '@app/analysis-engine';
import type { Logger } from '@app/core';
import type { Signal } from '@app/database';
import type { AnalysisSymbol, LifecyclePatch } from './analysis.repository.js';

export interface ISignalStore {
  openSignals(symbolId: string): Promise<Signal[]>;
  updateLifecycle(id: string, from: Signal['status'], patch: LifecyclePatch): Promise<boolean>;
}

export interface TrackResult {
  checked: number;
  changed: number;
}

/**
 * Moves open signals along their lifecycle (SPEC FR-22) with each closed
 * M1 bar, using the engine's `SignalLifecycle` (the backtester uses the same
 * class). Result in R is stored when a filled signal closes.
 */
export class SignalTracker {
  constructor(
    private readonly logger: Logger,
    private readonly signals: ISignalStore,
  ) {}

  async track(
    symbol: AnalysisSymbol,
    bar: { time: Date; closeTime: Date; high: string; low: string },
  ): Promise<TrackResult> {
    const open = await this.signals.openSignals(symbol.id);
    const scale = PriceScale.of(symbol.digits);
    const points: LifecycleBar = {
      time: bar.time.getTime(),
      closeTime: bar.closeTime.getTime(),
      high: scale.toPoints(bar.high),
      low: scale.toPoints(bar.low),
    };
    let changed = 0;
    for (const signal of open) {
      const levels = SignalTracker.levels(signal, scale);
      const before = SignalTracker.state(signal);
      const after = SignalLifecycle.step(levels, before, points);
      if (after.status === before.status) continue;
      const result =
        after.exitPrice === null ? null : SignalLifecycle.resultR(levels, after, after.exitPrice);
      const moved = await this.signals.updateLifecycle(signal.id, signal.status, {
        status: after.status,
        triggeredAt: after.triggeredAt === null ? null : new Date(after.triggeredAt),
        closedAt: after.closedAt === null ? null : new Date(after.closedAt),
        resultR: result === null ? null : result.toFixed(2),
      });
      if (moved) {
        changed += 1;
        this.logger.info(
          { signalId: signal.id, from: before.status, to: after.status },
          'signal moved',
        );
      }
    }
    return { checked: open.length, changed };
  }

  private static levels(signal: Signal, scale: PriceScale): LifecycleLevels {
    const p = (value: Signal['entry']): number => scale.toPoints(value.toFixed());
    return {
      direction: signal.direction,
      entry: p(signal.entry),
      stopLoss: p(signal.stopLoss),
      takeProfit1: p(signal.takeProfit1),
      takeProfit: p(signal.takeProfitFinal),
      expiresAt: signal.expiresAt.getTime(),
    };
  }

  /** Rebuilds the lifecycle state of an open signal from its row. */
  private static state(signal: Signal): LifecycleState {
    return {
      status: signal.status as LifecycleStatus,
      triggeredAt: signal.triggeredAt?.getTime() ?? null,
      tp1At: signal.status === 'TP1_HIT' ? signal.updatedAt.getTime() : null,
      closedAt: null,
      exitPrice: null,
    };
  }
}
