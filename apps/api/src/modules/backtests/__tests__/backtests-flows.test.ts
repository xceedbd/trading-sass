import 'reflect-metadata';
import { QUEUE_NAMES, RecordingJobQueue, RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe.runIf(Boolean(dbUrl))('backtests with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let queue: RecordingJobQueue;
  let adminToken: string;
  let customerToken: string;
  let symbolId: string;
  let configId: string;
  const runIds: string[] = [];

  const userToken = async (role: 'CUSTOMER' | 'ADMIN'): Promise<string> => {
    const email = `backtests-${randomUUID()}@example.com`;
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    await prisma.user.update({ where: { email }, data: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return String(login.body.data.accessToken);
  };
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const body = (extra: Record<string, unknown> = {}) => ({
    style: 'DAY',
    engineConfigId: configId,
    symbolIds: [symbolId],
    from: '2026-01-01T00:00:00Z',
    to: '2026-03-01T00:00:00Z',
    spreadPoints: 12,
    ...extra,
  });
  const start = async (extra: Record<string, unknown> = {}) => {
    const res = await request(app)
      .post('/api/v1/admin/backtests')
      .set(as(adminToken))
      .send(body(extra));
    if (res.status === 202) runIds.push(String(res.body.data.id));
    return res;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    queue = new RecordingJobQueue();
    app = buildTestApp({ prisma, mailer: new RecordingMailer(), jobQueue: queue });
    adminToken = await userToken('ADMIN');
    customerToken = await userToken('CUSTOMER');
    const name = `BA${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    symbolId = (
      await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 5,
          pipSize: '0.0001',
          contractSize: '100000',
          feedSymbol: `${name}m`,
          isActive: false,
          sortOrder: 991,
        },
      })
    ).id;
    configId = (
      await prisma.engineConfig.create({
        data: { style: 'DAY', version: 800_000 + Math.floor(Math.random() * 99_999), params: {} },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.backtestRun.deleteMany({ where: { id: { in: runIds } } });
    await prisma.engineConfig.deleteMany({ where: { id: configId } });
    await prisma.symbol.deleteMany({ where: { id: symbolId } });
    await prisma.$disconnect();
  });

  it('admins queue a run: stored QUEUED with options, one job per run', async () => {
    const res = await start();
    expect(res.status).toBe(202);
    const run = res.body.data;
    expect(run).toMatchObject({
      style: 'DAY',
      engineConfigId: configId,
      symbolIds: [symbolId],
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-03-01T00:00:00.000Z',
      status: 'QUEUED',
      options: { spreadPoints: 12, commissionPoints: 0, lookbackBars: 300 },
      metrics: null,
      finishedAt: null,
    });
    expect(queue.jobs.at(-1)).toEqual({
      queue: QUEUE_NAMES.BACKTEST,
      name: 'run',
      data: { runId: run.id },
      jobId: `backtest:${String(run.id)}`,
    });

    const one = await request(app)
      .get(`/api/v1/admin/backtests/${String(run.id)}`)
      .set(as(adminToken));
    expect(one.body.data).toMatchObject({ id: run.id, status: 'QUEUED' });
    const list = await request(app)
      .get('/api/v1/admin/backtests?style=DAY&pageSize=100')
      .set(as(adminToken));
    expect(list.status).toBe(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toContain(run.id);
  });

  it('returns stored trades with exact decimals', async () => {
    const res = await start();
    const runId = String(res.body.data.id);
    await prisma.backtestTrade.create({
      data: {
        runId,
        symbol: 'EURUSD',
        direction: 'BUY',
        entryTime: new Date('2026-01-02T10:00:00Z'),
        entry: '1.08450',
        stopLoss: '1.08200',
        takeProfit: '1.09200',
        exitTime: new Date('2026-01-03T10:00:00Z'),
        exitPrice: '1.09200',
        resultR: '2.00',
        meta: { outcome: 'tp' },
      },
    });
    const trades = await request(app)
      .get(`/api/v1/admin/backtests/${runId}/trades`)
      .set(as(adminToken));
    expect(trades.body.data).toEqual([
      expect.objectContaining({
        entry: '1.0845',
        stopLoss: '1.082',
        exitPrice: '1.092',
        resultR: '2.00',
        meta: { outcome: 'tp' },
      }),
    ]);
  });

  it('uses the active config of the style when none is given', async () => {
    const active = await prisma.engineConfig.findFirst({
      where: { style: 'SWING', isActive: true },
    });
    const res = await start({ style: 'SWING', engineConfigId: undefined });
    if (active) {
      expect(res.status).toBe(202);
      expect(res.body.data.engineConfigId).toBeDefined();
    } else {
      expect(res.status).toBe(404);
    }
  });

  it('rejects bad input', async () => {
    expect((await start({ style: 'SCALP' })).status).toBe(400); // config is for DAY
    expect((await start({ symbolIds: ['clnosuchsymbol0000000000001'] })).status).toBe(400);
    expect((await start({ to: '2025-12-01T00:00:00Z' })).status).toBe(400);
    expect((await start({ to: '2027-06-01T00:00:00Z' })).status).toBe(400); // > 366 days
    expect((await start({ engineConfigId: 'clnosuchconfig0000000000001' })).status).toBe(404);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/backtests/clnosuchrun000000000000001')
          .set(as(adminToken))
      ).status,
    ).toBe(404);
  });

  it('is admin-only', async () => {
    expect((await request(app).get('/api/v1/admin/backtests')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/backtests').set(as(customerToken))).status).toBe(
      403,
    );
    const res = await request(app)
      .post('/api/v1/admin/backtests')
      .set(as(customerToken))
      .send(body());
    expect(res.status).toBe(403);
  });
});
