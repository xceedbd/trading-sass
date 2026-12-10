import 'reflect-metadata';
import { RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';
const BASE = '/api/v1/admin/engine-configs';

describe('engine configs without a session', () => {
  it('needs sign-in', async () => {
    expect((await request(buildTestApp()).get(BASE)).status).toBe(401);
  });
});

// SCALP only: other suites read the DAY active config while this one runs.
describe.runIf(Boolean(dbUrl))('engine configs with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let admin: { id: string; auth: Record<string, string> };
  let customer: { auth: Record<string, string> };
  let originalActive: string[] = [];
  const created: string[] = [];

  const signup = async (role: 'CUSTOMER' | 'ADMIN') => {
    const email = `engine-${randomUUID()}@example.com`;
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.update({ where: { email }, data: { role } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    admin = await signup('ADMIN');
    customer = await signup('CUSTOMER');
    originalActive = (
      await prisma.engineConfig.findMany({
        where: { style: 'SCALP', isActive: true },
        select: { id: true },
      })
    ).map((r) => r.id);
  });

  afterAll(async () => {
    await prisma.engineConfig.updateMany({
      where: { id: { in: originalActive } },
      data: { isActive: true },
    });
    await prisma.engineConfig.deleteMany({ where: { id: { in: created } } });
    await prisma.auditLog.deleteMany({ where: { actorId: admin.id } });
    await prisma.$disconnect();
  });

  it('is admin-only', async () => {
    expect((await request(app).get(BASE).set(customer.auth)).status).toBe(403);
  });

  it('gives the defaults of a style with the owner floors', async () => {
    const res = await request(app).get(`${BASE}/defaults/SCALP`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.data.signal).toMatchObject({ minConfluences: 3, minRiskReward: 3 });
    expect(res.body.data.structure.biasWeights.SCALP).toEqual({ H6: 0.6, H4: 0.4 });
  });

  it('saves a new resolved version, then activates it as the only live one', async () => {
    const saved = await request(app)
      .post(BASE)
      .set(admin.auth)
      .send({
        style: 'SCALP',
        params: { signal: { minConfluences: 4 } },
        notes: 'Stricter confluence',
      });
    expect(saved.status).toBe(201);
    const v = saved.body.data as {
      id: string;
      version: number;
      isActive: boolean;
      params: { signal: { minConfluences: number; minRiskReward: number }; zone: unknown };
    };
    created.push(v.id);
    expect(v.isActive).toBe(false);
    expect(v.params.signal).toMatchObject({ minConfluences: 4, minRiskReward: 3 });
    expect(v.params.zone).toBeTypeOf('object');

    const second = await request(app)
      .post(BASE)
      .set(admin.auth)
      .send({ style: 'SCALP', params: {} });
    created.push(String(second.body.data.id));
    expect(second.body.data.version).toBeGreaterThan(v.version);

    const on = await request(app).post(`${BASE}/${v.id}/activate`).set(admin.auth);
    expect(on.status).toBe(200);
    expect(on.body.data.isActive).toBe(true);
    const active = await prisma.engineConfig.findMany({
      where: { style: 'SCALP', isActive: true },
    });
    expect(active.map((r) => r.id)).toEqual([v.id]);
    expect(
      await prisma.auditLog.count({
        where: { actorId: admin.id, action: 'ENGINE_CONFIG_ACTIVATE', entityId: v.id },
      }),
    ).toBe(1);

    const list = await request(app).get(BASE).query({ style: 'SCALP' }).set(admin.auth);
    const versions = (list.body.data as { version: number; style: string }[]).map((c) => c.version);
    expect(versions).toEqual([...versions].sort((a, b) => b - a));
    expect((list.body.data as { style: string }[]).every((c) => c.style === 'SCALP')).toBe(true);
  });

  it('refuses rules below the owner floors and unknown groups', async () => {
    const low = await request(app)
      .post(BASE)
      .set(admin.auth)
      .send({ style: 'SCALP', params: { signal: { minRiskReward: 2 } } });
    expect(low.status).toBe(400);
    expect(low.body.error.message).toMatch(/signal/i);
    const weights = await request(app)
      .post(BASE)
      .set(admin.auth)
      .send({ style: 'SCALP', params: { structure: { biasWeights: { SCALP: { H6: 0.9 } } } } });
    expect(weights.status).toBe(400);
    const typo = await request(app)
      .post(BASE)
      .set(admin.auth)
      .send({ style: 'SCALP', params: { signals: {} } });
    expect(typo.status).toBe(400);
    expect(typo.body.error.message).toMatch(/Unknown parameter group: signals/);
  });

  it('404s an unknown version', async () => {
    const res = await request(app)
      .get(`${BASE}/${'c'.repeat(25)}`)
      .set(admin.auth);
    expect(res.status).toBe(404);
  });
});
