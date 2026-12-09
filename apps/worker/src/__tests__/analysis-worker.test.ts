import { FixedClock, LoggerFactory, QUEUE_NAMES, RecordingJobQueue } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { CandleRepository } from '@app/market-data';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnalysisRepository } from '../jobs/analysis/analysis.repository.js';
import { AnalysisService, decisionTimeframe } from '../jobs/analysis/analysis.service.js';
import { AnalysisWorker } from '../jobs/analysis/analysis.worker.js';
import { SignalTracker } from '../jobs/analysis/signal-tracker.js';
import { ExplanationScheduler } from '../jobs/explanation/explanation.worker.js';
import { createWorkers } from '../jobs/index.js';
import {
  D1_CANDLES,
  M15_CANDLES,
  M15_START,
  TEST_ENGINE_PARAMS,
  toCandles,
} from './backtest-fixture.js';

const logger = LoggerFactory.silent();
const MIN = 60_000;
const M15 = 15 * MIN;

describe('AnalysisService (unit)', () => {
  it('runs each style at the close of its finest entry timeframe', () => {
    expect(decisionTimeframe('SCALP')).toBe('M1');
    expect(decisionTimeframe('DAY')).toBe('M5');
    expect(decisionTimeframe('SWING')).toBe('H1');
  });

  it('ignores an unknown symbol', async () => {
    const service = new AnalysisService(
      logger,
      {
        findSymbol: () => Promise.resolve(null),
        activeConfig: () => Promise.reject(new Error('unused')),
        hasOpenSignal: () => Promise.reject(new Error('unused')),
        createSignal: () => Promise.reject(new Error('unused')),
      },
      { range: () => Promise.reject(new Error('unused')) },
      new SignalTracker(logger, {
        openSignals: () => Promise.resolve([]),
        updateLifecycle: () => Promise.resolve(false),
      }),
    );
    expect(
      await service.onCandleClosed({ symbolId: 'x', timeframe: 'M5', time: new Date() }),
    ).toEqual({
      tracked: null,
      styles: [],
    });
  });
});

describe('AnalysisWorker', () => {
  it('validates candle.closed jobs and is registered only with a database', async () => {
    const seen: unknown[] = [];
    const worker = new AnalysisWorker(logger, {
      onCandleClosed: (event) => {
        seen.push(event);
        return Promise.resolve({ tracked: null, styles: [] });
      },
    });
    expect(worker.queueName).toBe(QUEUE_NAMES.ANALYSIS);
    const symbolId = 'clsym00000000000000000001';
    await worker.handle({
      name: 'candle.closed',
      data: { symbolId, timeframe: 'M5', time: '2026-01-19T10:00:00.000Z' },
      attemptsMade: 0,
    });
    expect(seen).toEqual([
      { symbolId, timeframe: 'M5', time: new Date('2026-01-19T10:00:00.000Z') },
    ]);
    await expect(
      worker.handle({
        name: 'candle.closed',
        data: { symbolId, timeframe: 'M7' },
        attemptsMade: 0,
      }),
    ).rejects.toThrow();

    const clock = new FixedClock('2026-12-09T12:00:00Z');
    const names = (analysis?: AnalysisWorker['handle']) =>
      createWorkers({
        logger,
        clock,
        redis: {} as never,
        ...(analysis
          ? { analysis: { onCandleClosed: () => Promise.resolve({ tracked: null, styles: [] }) } }
          : {}),
      }).map((w) => w.queueName);
    expect(names()).not.toContain(QUEUE_NAMES.ANALYSIS);
    expect(names(worker.handle.bind(worker))).toContain(QUEUE_NAMES.ANALYSIS);
  });
});

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('analysis with MySQL', () => {
  let prisma: PrismaClient;
  let service: AnalysisService;
  const jobs = new RecordingJobQueue();
  let symbolId: string;
  let configId: string;

  /** Close of M15 bar 22 (the CHoCH) = close of the M5 bar that opens 5 minutes before it. */
  const CHOCH_CLOSE = M15_START + 23 * M15;
  const m5 = (closeTime: number) => ({
    symbolId,
    timeframe: 'M5' as const,
    time: new Date(closeTime - 5 * MIN),
  });
  const m1 = (openTime: number) => ({
    symbolId,
    timeframe: 'M1' as const,
    time: new Date(openTime),
  });

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    const name = `AN${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    symbolId = (
      await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 1,
          pipSize: '1',
          contractSize: '1',
          feedSymbol: `${name}m`,
          sortOrder: 992,
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: {
          style: 'DAY',
          version: 990_000 + Math.floor(Math.random() * 9_999),
          params: TEST_ENGINE_PARAMS,
          isActive: true,
        },
      })
    ).id;
    const candles = new CandleRepository(prisma);
    await candles.insertMany(symbolId, 'D1', D1_CANDLES);
    await candles.insertMany(symbolId, 'M15', M15_CANDLES);
    // M1 bars after the signal: fill at 102.2, TP1 (107.4), final TP (117.0).
    await candles.insertMany(
      symbolId,
      'M1',
      toCandles(
        [
          [1050, 1052, 1030, 1035],
          [1035, 1036, 1020, 1025],
          [1025, 1080, 1024, 1078],
          [1078, 1175, 1076, 1172],
        ],
        CHOCH_CLOSE + 60 * MIN,
        MIN,
      ),
    );
    const repo = new AnalysisRepository(prisma);
    service = new AnalysisService(
      logger,
      repo,
      new CandleRepository(prisma),
      new SignalTracker(logger, repo),
      { listener: new ExplanationScheduler(logger, jobs) },
    );
  });

  afterAll(async () => {
    await prisma.signal.deleteMany({ where: { symbolId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.candle.deleteMany({ where: { symbolId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('no signal before the CHoCH closes; one signal at its close; a repeated event is a no-op', async () => {
    const before = await service.onCandleClosed(m5(CHOCH_CLOSE - M15));
    expect(before.styles).toEqual([
      { style: 'DAY', signalId: null, duplicate: false, rejections: ['NO_TRIGGER'] },
    ]);

    const first = await service.onCandleClosed(m5(CHOCH_CLOSE));
    expect(first.styles[0]).toMatchObject({ style: 'DAY', duplicate: false, rejections: [] });
    const again = await service.onCandleClosed(m5(CHOCH_CLOSE));
    expect(again.styles[0]?.rejections).toEqual(['OPEN_SIGNAL']);

    const signals = await prisma.signal.findMany({ where: { symbolId } });
    expect(signals).toHaveLength(1);
    const signal = signals[0];
    expect(signal).toMatchObject({
      style: 'DAY',
      direction: 'BUY',
      status: 'PENDING',
      engineConfigId: configId,
      confluenceCount: 6,
      score: 80,
    });
    expect(signal?.entry.toFixed()).toBe('102.2');
    expect(signal?.stopLoss.toFixed()).toBe('99.6');
    expect(signal?.takeProfit1.toFixed()).toBe('107.4');
    expect(signal?.takeProfitFinal.toFixed()).toBe('117');
    expect(signal?.riskReward.toFixed(2)).toBe('5.69');
    expect(signal?.expiresAt.getTime()).toBe(CHOCH_CLOSE + 720 * MIN);
    expect(signal?.analysisSnapshot).toMatchObject({
      scenario: { poiTimeframe: 'D1', entryTimeframe: 'M15', target: { price: '117.0' } },
    });
    // One explanation job for the new signal (F-029), none for the repeated event.
    expect(jobs.jobs).toEqual([
      {
        queue: QUEUE_NAMES.EXPLANATION,
        name: 'explain',
        data: { signalId: signal?.id },
        jobId: `explain:${signal?.id ?? ''}`,
      },
    ]);
  });

  it('the dedupe key blocks the same setup even when the open-signal check is bypassed', async () => {
    const repo = new AnalysisRepository(prisma);
    const existing = await prisma.signal.findFirstOrThrow({ where: { symbolId } });
    const bypass = new AnalysisService(
      logger,
      { ...bindAll(repo), hasOpenSignal: () => Promise.resolve(false) },
      new CandleRepository(prisma),
      new SignalTracker(logger, repo),
    );
    const result = await bypass.onCandleClosed(m5(CHOCH_CLOSE));
    expect(result.styles[0]).toMatchObject({ signalId: null, duplicate: true });
    expect(await prisma.signal.count({ where: { symbolId } })).toBe(1);
    expect(existing.dedupeKey).toContain('|DAY|BUY|M15|');
  });

  it('M1 closes move the signal: TRIGGERED → TP1_HIT → TP_HIT with +3.85R', async () => {
    const start = CHOCH_CLOSE + 60 * MIN;
    const statuses: string[] = [];
    for (let i = 0; i < 4; i++) {
      const result = await service.onCandleClosed(m1(start + i * MIN));
      expect(result.tracked?.checked).toBe(i === 0 ? 1 : 1);
      statuses.push((await prisma.signal.findFirstOrThrow({ where: { symbolId } })).status);
    }
    expect(statuses).toEqual(['PENDING', 'TRIGGERED', 'TP1_HIT', 'TP_HIT']);
    const done = await prisma.signal.findFirstOrThrow({ where: { symbolId } });
    expect(done.triggeredAt?.getTime()).toBe(start + MIN);
    expect(done.closedAt?.getTime()).toBe(start + 4 * MIN);
    expect(done.resultR?.toFixed(2)).toBe('3.85');
    // Closed signals are no longer tracked.
    expect((await service.onCandleClosed(m1(start + 3 * MIN))).tracked).toEqual({
      checked: 0,
      changed: 0,
    });
  });
});

/** Repository methods bound to it, so one can be overridden in a spread. */
function bindAll(repo: AnalysisRepository) {
  return {
    findSymbol: repo.findSymbol.bind(repo),
    activeConfig: repo.activeConfig.bind(repo),
    hasOpenSignal: repo.hasOpenSignal.bind(repo),
    createSignal: repo.createSignal.bind(repo),
  };
}
