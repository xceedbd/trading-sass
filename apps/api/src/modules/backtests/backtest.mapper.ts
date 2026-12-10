import type { BacktestTrade } from '@app/database';
import type { BacktestRunDto, BacktestTradeDto } from '@app/shared';
import type { BacktestRunWithConfig } from './backtests.repository.js';

/** Rows → API shapes: ISO dates, decimals as exact strings. */
export class BacktestMapper {
  static run(row: BacktestRunWithConfig): BacktestRunDto {
    return {
      id: row.id,
      style: row.style,
      engineConfigId: row.engineConfigId,
      engineConfigVersion: row.engineConfig.version,
      symbolIds: Array.isArray(row.symbols)
        ? row.symbols.filter((s): s is string => typeof s === 'string')
        : [],
      from: row.fromDate.toISOString(),
      to: row.toDate.toISOString(),
      status: row.status,
      options: row.options,
      metrics: row.metrics,
      error: row.error,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }

  static trade(row: BacktestTrade): BacktestTradeDto {
    return {
      id: row.id,
      symbol: row.symbol,
      direction: row.direction,
      entryTime: row.entryTime.toISOString(),
      entry: row.entry.toFixed(),
      stopLoss: row.stopLoss.toFixed(),
      takeProfit: row.takeProfit.toFixed(),
      exitTime: row.exitTime?.toISOString() ?? null,
      exitPrice: row.exitPrice?.toFixed() ?? null,
      resultR: row.resultR?.toFixed(2) ?? null,
      meta: row.meta,
    };
  }
}
