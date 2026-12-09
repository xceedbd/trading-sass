import { EngineConfig } from '@app/analysis-engine';
import { FixedClock, LoggerFactory, QUEUE_NAMES } from '@app/core';
import { DatabaseClient, ENGINE_CONFIGS, type PrismaClient } from '@app/database';
import { CandleRepository } from '@app/market-data';
import type { Timeframe } from '@app/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BacktestRunRepository,
  type BacktestRunJob,
} from '../jobs/backtest/backtest-run.repository.js';
import {
  BacktestRunService,
  type IBacktestRunStore,
  type ICandleSource,
} from '../jobs/backtest/backtest-run.service.js';
import {
  BACKTEST_RUN_JOB,
  BacktestWorker,
  backtestJobId,
} from '../jobs/backtest/backtest.worker.js';
import { createWorkers } from '../jobs/index.js';
import {
  D1_CANDLES,
  M15_CANDLES,
  M15_END,
  M15_START,
  TEST_ENGINE_PARAMS,
} from './backtest-fixture.js';

const logger = LoggerFactory.silent();
const clock = new FixedClock('2026-12-09T12:00:00.000Z');

const job: BacktestRunJob = {
  id: 'run-1',
  status: 'QUEUED',
  style: 'DAY',
  symbolIds: ['sym-1'],
  from: new Date(M15_START),
  to: new Date(M15_END),
  options: { spreadPoints: 0 },
  engineConfig: { style: 'DAY', version: 4, params: TEST_ENGINE_PARAMS },
};

class FakeStore implements IBacktestRunStore {
  started = 0;
  completed: { trades: number; metrics: Record<string, unknown> } | null = null;
  failed: string | null = null;
  constructor(public run: BacktestRunJob | null) {}
  findJob(): Promise<BacktestRunJob | null> {
    return Promise.resolve(this.run);
  }
  findSymbols() {
    return Promise.resolve([{ id: 'sym-1', name: 'EURUSD', digits: 1 }]);
  }
  start(): Promise<void> {
    this.started += 1;
    return Promise.resolve();
  }
  complete(_id: string, trades: readonly unknown[], metrics: Record<string, unknown>) {
    this.completed = { trades: trades.length, metrics };
    return Promise.resolve();
  }
  fail(_id: string, error: string) {
    this.failed = error;
    return Promise.resolve();
  }
}

class FakeCandles implements ICandleSource {
  calls: { tf: Timeframe; from: Date; to: Date }[] = [];
  range(_symbolId: string, tf: Timeframe, from: Date, to: Date) {
    this.calls.push({ tf, from, to });
    const list = tf === 'D1' ? D1_CANDLES : tf === 'M15' ? M15_CANDLES : [];
    return Promise.resolve(list.filter((c) => c.time >= from && c.time < to));
  }
}

describe('BacktestRunService', () => {
  it('runs the stored config on the stored candles and saves trades + metrics', async () => {
    const store = new FakeStore(job);
    const candles = new FakeCandles();
    const outcome = await new BacktestRunService(logger, clock, store, candles).execute('run-1');
    expect(outcome).toBe('done');
    expect(store.started).toBe(1);
    expect(store.completed?.trades).toBe(1);
    expect(store.completed?.metrics).toMatchObject({
      trades: 1,
      wins: 1,
      totalR: 3.85,
      engineConfigVersion: 4,
      bySymbol: { EURUSD: { trades: 1 } },
    });
    // Every DAY timeframe is loaded, with lookback history before `from`.
    expect(candles.calls.map((c) => c.tf)).toEqual(['D1', 'H12', 'H6', 'H1', 'M30', 'M15', 'M5']);
    const d1 = candles.calls[0];
    expect(d1 && d1.from.getTime()).toBe(M15_START - 300 * 1_440 * 60_000 * 2);
  });

  it('skips a missing or finished run', async () => {
    const service = (run: BacktestRunJob | null) =>
      new BacktestRunService(logger, clock, new FakeStore(run), new FakeCandles());
    expect(await service(null).execute('x')).toBe('skipped');
    expect(await service({ ...job, status: 'DONE' }).execute('x')).toBe('skipped');
  });

  it('marks a run with an invalid engine config FAILED without retrying', async () => {
    const store = new FakeStore({
      ...job,
      engineConfig: { ...job.engineConfig, params: { signal: { minRiskReward: 1 } } },
    });
    const outcome = await new BacktestRunService(logger, clock, store, new FakeCandles()).execute(
      'run-1',
    );
    expect(outcome).toBe('failed');
    expect(store.failed).toMatch(/Invalid signal params/);
  });

  it('marks FAILED and rethrows other errors so BullMQ retries', async () => {
    const store = new FakeStore(job);
    const broken: ICandleSource = { range: () => Promise.reject(new Error('db down')) };
    await expect(
      new BacktestRunService(logger, clock, store, broken).execute('run-1'),
    ).rejects.toThrow('db down');
    expect(store.failed).toBe('db down');
  });

  it('every seeded engine config parses with the engine', () => {
    for (const { style, params } of ENGINE_CONFIGS) {
      const config = EngineConfig.parse({ style, version: 1, params });
      expect(config.signal).toMatchObject({ minConfluences: 3, minRiskReward: 3 });
    }
  });
});

describe('BacktestWorker', () => {
  it('validates the job and runs the executor', async () => {
    const runs: string[] = [];
    const worker = new BacktestWorker(logger, {
      execute: (id) => {
        runs.push(id);
        return Promise.resolve('done');
      },
    });
    expect(worker.queueName).toBe(QUEUE_NAMES.BACKTEST);
    const runId = 'clrun000000000000000000001';
    await worker.handle({
      id: backtestJobId(runId),
      name: BACKTEST_RUN_JOB,
      data: { runId },
      attemptsMade: 0,
    });
    expect(runs).toEqual([runId]);
    await expect(
      worker.handle({ id: '2', name: BACKTEST_RUN_JOB, data: {}, attemptsMade: 0 }),
    ).rejects.toThrow();
  });

  it('is registered only with a database', () => {
    const redis = {} as never;
    const names = (backtests?: { execute: () => Promise<'done'> }) =>
      createWorkers({ logger, clock, redis, ...(backtests ? { backtests } : {}) }).map(
        (w) => w.queueName,
      );
    expect(names()).not.toContain(QUEUE_NAMES.BACKTEST);
    expect(names({ execute: () => Promise.resolve('done') })).toContain(QUEUE_NAMES.BACKTEST);
  });
});

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('backtest run with MySQL', () => {
  let prisma: PrismaClient;
  let symbolId: string;
  let configId: string;
  let runId: string;

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    const name = `BT${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const symbol = await prisma.symbol.create({
      data: {
        name,
        assetClass: 'FX',
        digits: 1,
        pipSize: '1',
        contractSize: '1',
        feedSymbol: `${name}m`,
        isActive: false,
        sortOrder: 990,
      },
    });
    symbolId = symbol.id;
    const config = await prisma.engineConfig.create({
      data: {
        style: 'DAY',
        version: 900_000 + Math.floor(Math.random() * 99_999),
        params: TEST_ENGINE_PARAMS,
      },
    });
    configId = config.id;
    const candles = new CandleRepository(prisma);
    await candles.insertMany(symbolId, 'D1', D1_CANDLES);
    await candles.insertMany(symbolId, 'M15', M15_CANDLES);
    const run = await prisma.backtestRun.create({
      data: {
        engineConfigId: configId,
        style: 'DAY',
        symbols: [symbolId],
        fromDate: new Date(M15_START),
        toDate: new Date(M15_END),
        options: { spreadPoints: 0, commissionPoints: 0, lookbackBars: 300 },
      },
    });
    runId = run.id;
  });

  afterAll(async () => {
    await prisma.backtestRun.deleteMany({ where: { engineConfigId: configId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.candle.deleteMany({ where: { symbolId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('stores DONE with metrics and trades; a retry is a no-op', async () => {
    const service = new BacktestRunService(
      logger,
      clock,
      new BacktestRunRepository(prisma),
      new CandleRepository(prisma),
    );
    expect(await service.execute(runId)).toBe('done');
    const run = await prisma.backtestRun.findUniqueOrThrow({
      where: { id: runId },
      include: { trades: true },
    });
    expect(run.status).toBe('DONE');
    expect(run.finishedAt?.toISOString()).toBe('2026-12-09T12:00:00.000Z');
    expect(run.metrics).toMatchObject({ trades: 1, totalR: 3.85 });
    expect(run.trades).toHaveLength(1);
    const trade = run.trades[0];
    expect(trade?.direction).toBe('BUY');
    expect(trade?.entry.toFixed()).toBe('102.2');
    expect(trade?.exitPrice?.toFixed()).toBe('117');
    expect(trade?.resultR?.toFixed(2)).toBe('3.85');
    expect(trade?.meta).toMatchObject({ outcome: 'tp', filled: true, takeProfit1: '107.4' });

    expect(await service.execute(runId)).toBe('skipped');
    expect(await prisma.backtestTrade.count({ where: { runId } })).toBe(1);
  });
});
