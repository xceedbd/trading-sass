import { EngineConfig, EngineError, type Candle } from '@app/analysis-engine';
import { BacktestRunner, MetricsCalculator, type BacktestTrade } from '@app/backtester';
import type { IClock, Logger } from '@app/core';
import { STYLE_TIMEFRAMES, TIMEFRAME_MINUTES, type Timeframe } from '@app/shared';
import { z } from 'zod';
import type {
  BacktestRunJob,
  BacktestSymbol,
  BacktestTradeRow,
} from './backtest-run.repository.js';

/** Candle store (CandleRepository from @app/market-data in production). */
export interface ICandleSource {
  range(
    symbolId: string,
    timeframe: Timeframe,
    from: Date,
    to: Date,
  ): Promise<
    { time: Date; open: string; high: string; low: string; close: string; volume: number }[]
  >;
}

/** What the service needs from the run store (BacktestRunRepository). */
export interface IBacktestRunStore {
  findJob(id: string): Promise<BacktestRunJob | null>;
  findSymbols(ids: readonly string[]): Promise<BacktestSymbol[]>;
  start(id: string): Promise<void>;
  complete(
    id: string,
    trades: readonly BacktestTradeRow[],
    metrics: Record<string, unknown>,
    finishedAt: Date,
  ): Promise<void>;
  fail(id: string, error: string, finishedAt: Date): Promise<void>;
}

export const backtestOptionsSchema = z.object({
  spreadPoints: z.number().int().min(0).default(0),
  commissionPoints: z.number().int().min(0).default(0),
  lookbackBars: z.number().int().min(1).default(300),
});

export type BacktestRunOutcome = 'done' | 'skipped' | 'failed';

/**
 * Executes one stored backtest run: loads the engine config version and the
 * candles of every style timeframe (with enough history before `from` for
 * the lookback window, ×2 for weekends and holidays), runs `BacktestRunner`
 * per symbol and stores trades + metrics (overall and per symbol).
 * Retry-safe: a rerun clears the earlier attempt's trades; a DONE run is
 * never run again.
 */
export class BacktestRunService {
  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly runs: IBacktestRunStore,
    private readonly candles: ICandleSource,
    private readonly runner = new BacktestRunner(),
  ) {}

  async execute(runId: string): Promise<BacktestRunOutcome> {
    const run = await this.runs.findJob(runId);
    if (!run || run.status === 'DONE') return 'skipped';
    await this.runs.start(runId);
    try {
      const config = EngineConfig.parse(run.engineConfig);
      const options = backtestOptionsSchema.parse(run.options ?? {});
      const symbols = await this.runs.findSymbols(run.symbolIds);
      const all: BacktestTrade[] = [];
      const bySymbol: Record<string, unknown> = {};
      let steps = 0;
      for (const symbol of symbols) {
        const result = this.runner.run({
          symbol: symbol.name,
          digits: symbol.digits,
          config,
          candles: await this.load(symbol.id, run, options.lookbackBars),
          options: {
            from: run.from.getTime(),
            to: run.to.getTime(),
            lookbackBars: options.lookbackBars,
            costs: {
              spreadPoints: options.spreadPoints,
              commissionPoints: options.commissionPoints,
            },
          },
        });
        all.push(...result.trades);
        bySymbol[symbol.name] = result.metrics;
        steps += result.steps;
      }
      const metrics = {
        ...MetricsCalculator.compute(all, run.from.getTime(), run.to.getTime()),
        engineConfigVersion: config.version,
        steps,
        bySymbol,
      };
      await this.runs.complete(
        runId,
        all.map((t) => BacktestRunService.row(t)),
        metrics,
        this.clock.now(),
      );
      this.logger.info({ runId, trades: all.length, steps }, 'backtest done');
      return 'done';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.runs.fail(runId, message, this.clock.now());
      this.logger.warn({ runId, err: error }, 'backtest failed');
      // Bad config/input won't get better on retry; anything else (DB, network) may.
      if (error instanceof EngineError || error instanceof z.ZodError) return 'failed';
      throw error;
    }
  }

  private async load(
    symbolId: string,
    run: BacktestRunJob,
    lookbackBars: number,
  ): Promise<Partial<Record<Timeframe, Candle[]>>> {
    const { bias, structure, entry } = STYLE_TIMEFRAMES[run.style];
    const candles: Partial<Record<Timeframe, Candle[]>> = {};
    for (const tf of [...bias, ...structure, ...entry]) {
      const minutes = tf === 'MN1' ? 31 * 1_440 : TIMEFRAME_MINUTES[tf];
      const historyMs = lookbackBars * minutes * 60_000 * 2;
      const rows = await this.candles.range(
        symbolId,
        tf,
        new Date(run.from.getTime() - historyMs),
        run.to,
      );
      candles[tf] = rows.map((c) => ({
        time: c.time.getTime(),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }));
    }
    return candles;
  }

  static row(trade: BacktestTrade): BacktestTradeRow {
    const filled = trade.entryTime !== null;
    return {
      symbol: trade.symbol,
      direction: trade.direction,
      entryTime: new Date(trade.entryTime ?? trade.signalTime),
      entry: trade.entry,
      stopLoss: trade.stopLoss,
      takeProfit: trade.takeProfit,
      exitTime: trade.exitTime === null ? null : new Date(trade.exitTime),
      exitPrice: trade.exitPrice,
      resultR: trade.resultR === null ? null : trade.resultR.toFixed(2),
      meta: {
        outcome: trade.outcome,
        filled,
        signalTime: new Date(trade.signalTime).toISOString(),
        takeProfit1: trade.takeProfit1,
        partialAt: trade.partialAt === null ? null : new Date(trade.partialAt).toISOString(),
        plannedRR: trade.signal.riskReward,
        confluences: trade.signal.confluences.map((c) => c.code),
        dedupeKey: trade.signal.dedupeKey,
      },
    };
  }
}
