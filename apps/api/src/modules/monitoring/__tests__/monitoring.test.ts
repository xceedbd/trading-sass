import 'reflect-metadata';
import {
  MonitorStore,
  RecordingMailer,
  StaticQueueMonitor,
  type KeyValueClient,
  type MonitorReport,
} from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const TOKEN = 'metrics-token-0123456789';
// buildTestApp's clock is 2026-12-09T12:00:00Z.

class MemoryKv implements KeyValueClient {
  readonly values = new Map<string, string>();
  get(key: string): Promise<string | null> {
    return Promise.resolve(this.values.get(key) ?? null);
  }
  set(key: string, value: string): Promise<unknown> {
    this.values.set(key, value);
    return Promise.resolve('OK');
  }
}

const report = (over: Partial<MonitorReport> = {}): MonitorReport => ({
  checkedAt: '2026-12-09T11:59:30.000Z',
  checks: [
    { name: 'worker-heartbeat', status: 'ok', message: 'Worker is alive', value: 1000 },
    { name: 'feed', status: 'fail', message: 'No new candles for XAUUSD', value: 600000 },
    { name: 'failed-orders', status: 'skipped', message: 'No database', value: null },
  ],
  ...over,
});

const healthyStore = () => {
  const kv = new MemoryKv();
  kv.values.set('worker:heartbeat', '2026-12-09T11:59:00.000Z');
  kv.values.set('monitor:report', JSON.stringify(report()));
  return new MonitorStore(kv);
};

const queues = new StaticQueueMonitor({
  counts: [
    { queue: 'execution', waiting: 3, active: 1, delayed: 0, failed: 2, oldestWaitingMs: 45_000 },
  ],
});

describe('metrics endpoint', () => {
  it('is off without METRICS_TOKEN', async () => {
    const res = await request(buildTestApp()).get('/api/v1/monitoring/metrics');
    expect(res.status).toBe(404);
  });

  it('needs the right bearer token', async () => {
    const app = buildTestApp({ env: { METRICS_TOKEN: TOKEN } });
    expect((await request(app).get('/api/v1/monitoring/metrics')).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/monitoring/metrics')
          .set('Authorization', 'Bearer wrong-token-0123456789')
      ).status,
    ).toBe(401);
  });

  it('serves Prometheus text with queues, heartbeat and check results', async () => {
    const app = buildTestApp({
      env: { METRICS_TOKEN: TOKEN },
      monitorStore: healthyStore(),
      queueMonitor: queues,
    });
    const res = await request(app)
      .get('/api/v1/monitoring/metrics')
      .set('Authorization', `Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/plain');
    expect(res.text).toContain('trading_api_up 1');
    expect(res.text).toContain('trading_worker_heartbeat_age_seconds 60');
    expect(res.text).toContain('trading_queue_waiting{queue="execution"} 3');
    expect(res.text).toContain('trading_queue_oldest_waiting_seconds{queue="execution"} 45');
    expect(res.text).toContain('trading_check_status{check="feed"} 2');
    expect(res.text).toContain('trading_check_status{check="worker-heartbeat"} 0');
    expect(res.text).not.toContain('failed-orders');
  });
});

describe.runIf(Boolean(dbUrl))('system status with MySQL', () => {
  let prisma: PrismaClient;
  const login = async (app: ReturnType<typeof buildTestApp>, role: 'ADMIN' | 'CUSTOMER') => {
    const email = `monitor-${randomUUID()}@example.com`;
    const password = 'Str0ng-passphrase';
    await request(app).post('/api/v1/auth/register').send({
      email,
      password,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    await prisma.user.update({ where: { email }, data: { role } });
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    return { Authorization: `Bearer ${String(res.body.data.accessToken)}` };
  };

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('shows the worker report, worst status first-class, admins only', async () => {
    const app = buildTestApp({
      prisma,
      mailer: new RecordingMailer(),
      monitorStore: healthyStore(),
    });
    const customer = await login(app, 'CUSTOMER');
    expect((await request(app).get('/api/v1/monitoring/status').set(customer)).status).toBe(403);
    const admin = await login(app, 'ADMIN');
    const res = await request(app).get('/api/v1/monitoring/status').set(admin);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'fail',
      workerHeartbeatAt: '2026-12-09T11:59:00.000Z',
      checkedAt: '2026-12-09T11:59:30.000Z',
    });
    expect(res.body.data.checks).toHaveLength(3);
  });

  it('flags a dead worker and a stopped monitor itself', async () => {
    const kv = new MemoryKv();
    kv.values.set(
      'monitor:report',
      JSON.stringify(report({ checkedAt: '2026-12-09T11:00:00.000Z' })),
    );
    const app = buildTestApp({
      prisma,
      mailer: new RecordingMailer(),
      monitorStore: new MonitorStore(kv),
    });
    const admin = await login(app, 'ADMIN');
    const res = await request(app).get('/api/v1/monitoring/status').set(admin);
    const checks = res.body.data.checks as { name: string; status: string; message: string }[];
    expect(checks.slice(0, 2)).toEqual([
      expect.objectContaining({
        name: 'worker-heartbeat',
        status: 'fail',
        message: 'The worker is not running',
      }),
      expect.objectContaining({ name: 'monitor', status: 'fail' }),
    ]);
    expect(checks.filter((c) => c.name === 'worker-heartbeat')).toHaveLength(1);
  });

  it('warns when Redis is not configured', async () => {
    const app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    const admin = await login(app, 'ADMIN');
    const res = await request(app).get('/api/v1/monitoring/status').set(admin);
    expect(res.body.data).toMatchObject({ status: 'warn', checks: [{ name: 'redis' }] });
  });
});
