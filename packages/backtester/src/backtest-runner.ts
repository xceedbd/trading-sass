import { PriceScale, StylePipeline, type Candle, type EngineConfig } from '@app/analysis-engine';
import { TIMEFRAME_MINUTES, type Timeframe, type TradingStyle } from '@app/shared';
import { CandleWindow } from './candle-window.js';
import { MetricsCalculator } from './metrics.js';
import { TradeSimulator, type ExecutionBar } from './trade-simulator.js';
import type { BacktestMetrics, BacktestOptions, BacktestTrade, CostModel } from './types.js';

export interface BacktestInput {
  symbol: string;
  digits: number;
  config: EngineConfig;
  /** Full history per timeframe, oldest first (style timeframes + optional execution TF). */
  candles: Partial<Record<Timeframe, readonly Candle[]>>;
  options: BacktestOptions;
}

export interface BacktestResult {
  symbol: string;
  style: TradingStyle;
  configVersion: number;
  /** Engine runs (one per close of the finest entry-timeframe bar in the window). */
  steps: number;
  trades: BacktestTrade[];
  metrics: BacktestMetrics;
}

export const DEFAULT_LOOKBACK_BARS = 300;

/**
 * Event-driven replay (DETECTION_RULES §14) through the **same**
 * `StylePipeline` the live analysis uses: at every close of the finest
 * entry-timeframe bar in the window, the engine sees only the candles closed
 * by then (last `lookbackBars` per timeframe). A signal becomes a pending
 * trade followed bar by bar on the execution candles; while it is pending or
 * open no new signal is taken (the live "no open signal" rule), and a
 * dedupe key is used once.
 */
export class BacktestRunner {
  run({ symbol, digits, config, candles, options }: BacktestInput): BacktestResult {
    const pipeline = StylePipeline.for(config);
    const costs: CostModel = {
      spreadPoints: options.costs?.spreadPoints ?? 0,
      commissionPoints: options.costs?.commissionPoints ?? 0,
    };
    const lookback = options.lookbackBars ?? DEFAULT_LOOKBACK_BARS;
    const { bias, structure, entry } = pipeline.timeframes;
    const windows = new Map<Timeframe, CandleWindow>();
    for (const tf of [...bias, ...structure, ...entry]) {
      const list = candles[tf];
      if (list && list.length > 0) windows.set(tf, new CandleWindow(tf, list));
    }
    const finest = entry
      .filter((tf) => windows.has(tf))
      .sort((a, b) => TIMEFRAME_MINUTES[a] - TIMEFRAME_MINUTES[b])[0];
    const empty = { symbol, style: config.style, configVersion: config.version };
    if (!finest) {
      return {
        ...empty,
        steps: 0,
        trades: [],
        metrics: MetricsCalculator.compute([], options.from, options.to),
      };
    }

    const execTf = options.executionTimeframe ?? finest;
    const execBars = BacktestRunner.executionBars(candles[execTf] ?? [], execTf, digits);
    const simulator = new TradeSimulator(PriceScale.of(digits), costs);
    const trades: BacktestTrade[] = [];
    const seen = new Set<string>();
    let next = 0;
    const advance = (until: number): void => {
      for (; next < execBars.length && (execBars[next]?.closeTime ?? Infinity) <= until; next++) {
        const bar = execBars[next];
        if (!bar || !simulator.busy) continue;
        const done = simulator.step(bar);
        if (done) trades.push(done);
      }
    };

    const decisions = (windows.get(finest)?.closeTimes ?? []).filter(
      (t) => t > options.from && t <= options.to,
    );
    for (const time of decisions) {
      advance(time);
      if (simulator.busy) continue;
      const visible: Partial<Record<Timeframe, Candle[]>> = {};
      for (const [tf, window] of windows) visible[tf] = window.closedAt(time, lookback);
      const { signal } = pipeline.run({
        symbol,
        digits,
        candles: visible,
        spreadPoints: costs.spreadPoints,
      });
      if (signal && !seen.has(signal.dedupeKey)) {
        seen.add(signal.dedupeKey);
        simulator.open(signal, time);
      }
    }
    advance(options.to);
    const last = execBars[next - 1];
    if (last) {
      const done = simulator.finish(last.close, last.closeTime);
      if (done) trades.push(done);
    }
    return {
      ...empty,
      steps: decisions.length,
      trades,
      metrics: MetricsCalculator.compute(trades, options.from, options.to),
    };
  }

  private static executionBars(
    candles: readonly Candle[],
    timeframe: Timeframe,
    digits: number,
  ): ExecutionBar[] {
    const scale = PriceScale.of(digits);
    return candles.map((c) => ({
      time: c.time,
      closeTime: CandleWindow.closeTime(c.time, timeframe),
      high: scale.toPoints(c.high),
      low: scale.toPoints(c.low),
      close: scale.toPoints(c.close),
    }));
  }
}
