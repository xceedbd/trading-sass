import { BaseRepository } from '@app/core';
import { Prisma, type BacktestRun, type PrismaClient, type TradingStyle } from '@app/database';

/** A run with what the worker needs to execute it. */
export interface BacktestRunJob {
  id: string;
  status: string;
  style: TradingStyle;
  symbolIds: string[];
  from: Date;
  to: Date;
  options: unknown;
  engineConfig: { style: TradingStyle; version: number; params: unknown };
}

export interface BacktestSymbol {
  id: string;
  name: string;
  digits: number;
}

/** One `backtest_trades` row; prices are decimal strings. */
export interface BacktestTradeRow {
  symbol: string;
  direction: 'BUY' | 'SELL';
  entryTime: Date;
  entry: string;
  stopLoss: string;
  takeProfit: string;
  exitTime: Date | null;
  exitPrice: string | null;
  resultR: string | null;
  meta: Record<string, unknown>;
}

/** `backtest_runs` + `backtest_trades` for the backtest worker (F-027b). */
export class BacktestRunRepository extends BaseRepository<
  BacktestRun,
  Prisma.BacktestRunWhereInput,
  Prisma.BacktestRunUncheckedCreateInput,
  Prisma.BacktestRunUncheckedUpdateInput,
  Prisma.BacktestRunOrderByWithRelationInput
> {
  protected readonly entityName = 'BacktestRun';

  constructor(private readonly prisma: PrismaClient) {
    super(prisma.backtestRun);
  }

  async findJob(id: string): Promise<BacktestRunJob | null> {
    const run = await this.prisma.backtestRun.findUnique({
      where: { id },
      include: { engineConfig: true },
    });
    if (!run) return null;
    const symbolIds = Array.isArray(run.symbols)
      ? run.symbols.filter((s): s is string => typeof s === 'string')
      : [];
    return {
      id: run.id,
      status: run.status,
      style: run.style,
      symbolIds,
      from: run.fromDate,
      to: run.toDate,
      options: run.options,
      engineConfig: {
        style: run.engineConfig.style,
        version: run.engineConfig.version,
        params: run.engineConfig.params,
      },
    };
  }

  findSymbols(ids: readonly string[]): Promise<BacktestSymbol[]> {
    return this.prisma.symbol.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, name: true, digits: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  /** RUNNING, with trades of an earlier (retried) attempt removed. */
  async start(id: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.backtestTrade.deleteMany({ where: { runId: id } }),
      this.prisma.backtestRun.update({
        where: { id },
        data: { status: 'RUNNING', error: null, metrics: Prisma.DbNull, finishedAt: null },
      }),
    ]);
  }

  async complete(
    id: string,
    trades: readonly BacktestTradeRow[],
    metrics: Record<string, unknown>,
    finishedAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.backtestTrade.createMany({
        data: trades.map((t) => ({
          runId: id,
          symbol: t.symbol,
          direction: t.direction,
          entryTime: t.entryTime,
          entry: new Prisma.Decimal(t.entry),
          stopLoss: new Prisma.Decimal(t.stopLoss),
          takeProfit: new Prisma.Decimal(t.takeProfit),
          exitTime: t.exitTime,
          exitPrice: t.exitPrice === null ? null : new Prisma.Decimal(t.exitPrice),
          resultR: t.resultR === null ? null : new Prisma.Decimal(t.resultR),
          meta: t.meta as Prisma.InputJsonValue,
        })),
      }),
      this.prisma.backtestRun.update({
        where: { id },
        data: { status: 'DONE', metrics: metrics as Prisma.InputJsonValue, finishedAt },
      }),
    ]);
  }

  async fail(id: string, error: string, finishedAt: Date): Promise<void> {
    await this.prisma.backtestRun.update({
      where: { id },
      data: { status: 'FAILED', error: error.slice(0, 2_000), finishedAt },
    });
  }
}
