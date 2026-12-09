import {
  FixedClock,
  LlmError,
  LoggerFactory,
  NoJobQueue,
  QUEUE_NAMES,
  type ILlmClient,
  type LlmRequest,
  type LlmResponse,
} from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import { SignalExplainer } from '@app/llm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ExplanationRepository,
  type SignalToExplain,
} from '../jobs/explanation/explanation.repository.js';
import {
  ExplanationService,
  type IExplanationStore,
} from '../jobs/explanation/explanation.service.js';
import { ExplanationScheduler, ExplanationWorker } from '../jobs/explanation/explanation.worker.js';
import { createWorkers } from '../jobs/index.js';

const logger = LoggerFactory.silent();
const d = (v: string): Prisma.Decimal => new Prisma.Decimal(v);

class ScriptedLlm implements ILlmClient {
  readonly requests: LlmRequest[] = [];
  constructor(private readonly answers: (string | Error)[]) {}
  complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const next = this.answers.shift() ?? new Error('no answer');
    return next instanceof Error
      ? Promise.reject(next)
      : Promise.resolve({ text: next, model: 'claude-opus-5-5' });
  }
}

const signalRow = (over: Partial<SignalToExplain> = {}): SignalToExplain =>
  ({
    id: 'sig1',
    style: 'DAY',
    direction: 'BUY',
    entryLow: d('101.9'),
    entryHigh: d('102.2'),
    entry: d('102.2'),
    stopLoss: d('99.6'),
    takeProfit1: d('107.4'),
    takeProfitFinal: d('117'),
    riskReward: d('5.69'),
    score: 80,
    confluenceCount: 6,
    confluences: [{ code: 'HTF_BIAS', label: 'D1 bias bullish', timeframe: 'D1' }],
    timeframes: { bias: ['D1'], structure: ['H1'], entry: ['M15'] },
    analysisSnapshot: { scenario: { target: { price: '117.0' } } },
    explanation: null,
    symbol: { name: 'TESTUSD' },
    ...over,
  }) as SignalToExplain;

class MemoryStore implements IExplanationStore {
  saved: { id: string; text: string; model: string }[] = [];
  constructor(private readonly row: SignalToExplain | null) {}
  findToExplain(): Promise<SignalToExplain | null> {
    return Promise.resolve(this.row);
  }
  saveExplanation(id: string, text: string, model: string): Promise<boolean> {
    this.saved.push({ id, text, model });
    return Promise.resolve(true);
  }
}

const GROUNDED =
  'TESTUSD is bullish on D1. Price returned to a demand zone from 101.9 to 102.2 and M15 broke structure up, so the engine buys at 102.2 with the stop at 99.6. Half closes at 107.4 (1:2), the stop moves to entry and the rest targets 117.0, a 5.69R idea.';

describe('ExplanationService (unit)', () => {
  const service = (row: SignalToExplain | null, llm: ILlmClient) => {
    const store = new MemoryStore(row);
    return { store, service: new ExplanationService(logger, store, new SignalExplainer(llm)) };
  };

  it('stores a grounded explanation with the model that wrote it', async () => {
    const llm = new ScriptedLlm([GROUNDED]);
    const { store, service: s } = service(signalRow(), llm);
    await expect(s.explain('sig1')).resolves.toBe('explained');
    expect(store.saved).toEqual([{ id: 'sig1', text: GROUNDED, model: 'claude-opus-5-5' }]);
    expect(llm.requests[0]?.prompt).toContain('"stopLoss": "99.6"');
    expect(llm.requests[0]?.prompt).toContain('"symbol": "TESTUSD"');
  });

  it('never stores text with a price that is not in the signal', async () => {
    const llm = new ScriptedLlm(['Stop at 98.0.', 'Target 120.']);
    const { store, service: s } = service(signalRow(), llm);
    await expect(s.explain('sig1')).resolves.toBe('ungrounded');
    expect(store.saved).toEqual([]);
  });

  it('skips missing and already explained signals without calling the model', async () => {
    const llm = new ScriptedLlm([]);
    await expect(service(null, llm).service.explain('x')).resolves.toBe('missing');
    await expect(
      service(signalRow({ explanation: 'done' }), llm).service.explain('sig1'),
    ).resolves.toBe('already_explained');
    expect(llm.requests).toEqual([]);
  });

  it('final model errors end the job; rate limits and outages are retried by the queue', async () => {
    const refused = service(signalRow(), new ScriptedLlm([new LlmError('refusal', 'no')]));
    await expect(refused.service.explain('sig1')).resolves.toBe('refused');
    const bad = service(signalRow(), new ScriptedLlm([new LlmError('invalid', 'bad key')]));
    await expect(bad.service.explain('sig1')).resolves.toBe('failed');
    const limited = service(signalRow(), new ScriptedLlm([new LlmError('rate_limited', 'wait')]));
    await expect(limited.service.explain('sig1')).rejects.toBeInstanceOf(LlmError);
  });
});

describe('ExplanationWorker / ExplanationScheduler', () => {
  it('validates the job and runs only when configured', async () => {
    const worker = new ExplanationWorker(logger, { explain: () => Promise.resolve('explained') });
    expect(worker.queueName).toBe(QUEUE_NAMES.EXPLANATION);
    await expect(
      worker.handle({
        name: 'explain',
        data: { signalId: 'cm0abcdefghijklmnopqrstu' },
        attemptsMade: 0,
      }),
    ).resolves.toBe('explained');
    await expect(worker.handle({ name: 'explain', data: {}, attemptsMade: 0 })).rejects.toThrow();

    const base = { logger, clock: new FixedClock('2026-12-09T12:00:00Z'), redis: {} as never };
    expect(createWorkers(base).map((w) => w.queueName)).not.toContain(QUEUE_NAMES.EXPLANATION);
    expect(
      createWorkers({
        ...base,
        explanations: { explain: () => Promise.resolve('explained') },
      }).map((w) => w.queueName),
    ).toContain(QUEUE_NAMES.EXPLANATION);
  });

  it('a failed enqueue does not fail the analysis job', async () => {
    await expect(
      new ExplanationScheduler(logger, new NoJobQueue()).signalCreated('sig1'),
    ).resolves.toBeUndefined();
  });
});

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('ExplanationRepository with MySQL', () => {
  let prisma: PrismaClient;
  let symbolId: string;
  let configId: string;
  let signalId: string;

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    const name = `EX${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    symbolId = (
      await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 1,
          pipSize: '1',
          contractSize: '1',
          feedSymbol: `${name}m`,
          sortOrder: 993,
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: { style: 'DAY', version: 980_000 + Math.floor(Math.random() * 9_999), params: {} },
      })
    ).id;
    signalId = (
      await prisma.signal.create({
        data: {
          symbolId,
          engineConfigId: configId,
          style: 'DAY',
          direction: 'BUY',
          entryLow: d('101.9'),
          entryHigh: d('102.2'),
          entry: d('102.2'),
          stopLoss: d('99.6'),
          takeProfit1: d('107.4'),
          takeProfitFinal: d('117'),
          riskReward: d('5.69'),
          score: 80,
          confluenceCount: 6,
          confluences: [],
          timeframes: {},
          analysisSnapshot: {},
          dedupeKey: `${name}|DAY|BUY|test`,
          expiresAt: new Date('2026-12-10T00:00:00Z'),
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.signal.deleteMany({ where: { symbolId } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('explains a stored signal once; a re-run leaves the text alone', async () => {
    const repo = new ExplanationRepository(prisma);
    const llm = new ScriptedLlm([GROUNDED.replace('TESTUSD', 'The pair')]);
    const service = new ExplanationService(logger, repo, new SignalExplainer(llm));
    await expect(service.explain(signalId)).resolves.toBe('explained');
    await expect(service.explain(signalId)).resolves.toBe('already_explained');
    expect(llm.requests).toHaveLength(1);
    expect(await repo.saveExplanation(signalId, 'other', 'm')).toBe(false);

    const row = await prisma.signal.findUniqueOrThrow({ where: { id: signalId } });
    expect(row.explanation).toContain('buys at 102.2');
    expect(row.explanationModel).toBe('claude-opus-5-5');
  });
});
