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

describe.runIf(Boolean(dbUrl))('plans with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let adminToken: string;
  let customerToken: string;
  const createdIds: string[] = [];

  /** Registers a user (optionally promoted to admin) and returns a fresh access token. */
  const userToken = async (role: 'CUSTOMER' | 'ADMIN'): Promise<string> => {
    const email = `plans-${randomUUID()}@example.com`;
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

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    adminToken = await userToken('ADMIN');
    customerToken = await userToken('CUSTOMER');
  });
  afterAll(async () => {
    await prisma.plan.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.$disconnect();
  });

  const code = () => `T_${randomUUID().slice(0, 8).toUpperCase()}`;
  const newPlan = (planCode: string) => ({
    code: planCode.toLowerCase(),
    name: 'Test plan',
    priceUsd: '49.00',
    maxSymbols: 5,
    maxBrokerAccounts: 1,
    allowedStyles: ['SCALP', 'DAY', 'SWING'],
    sortOrder: 900,
  });
  const create = async (planCode: string) => {
    const res = await request(app)
      .post('/api/v1/plans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(newPlan(planCode));
    if (res.status === 201) createdIds.push(String(res.body.data.id));
    return res;
  };

  it('admins create plans; codes are unique and upper-case; money is a decimal string', async () => {
    const planCode = code();
    const res = await create(planCode);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: planCode,
      priceUsd: '49.00',
      intervalDays: 30,
      allowAutoTrading: true,
      isActive: true,
    });
    expect((await create(planCode)).status).toBe(409);
  });

  it('customers and anonymous users cannot manage plans', async () => {
    const asCustomer = await request(app)
      .post('/api/v1/plans')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(newPlan(code()));
    expect(asCustomer.status).toBe(403);
    expect((await request(app).post('/api/v1/plans').send(newPlan(code()))).status).toBe(401);
    const list = await request(app)
      .get('/api/v1/plans/admin')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(list.status).toBe(403);
  });

  it('admins edit price and limits; the code never changes', async () => {
    const planCode = code();
    const id = String((await create(planCode)).body.data.id);
    const res = await request(app)
      .patch(`/api/v1/plans/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ priceUsd: 59.5, maxSymbols: 7, code: 'HACKED' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ code: planCode, priceUsd: '59.50', maxSymbols: 7 });

    const stored = await prisma.plan.findUniqueOrThrow({ where: { id } });
    expect(stored.priceUsd.toFixed(2)).toBe('59.50');

    const empty = await request(app)
      .patch(`/api/v1/plans/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(empty.status).toBe(400);
    const missing = await request(app)
      .patch('/api/v1/plans/clxxxxxxxxxxxxxxxxxxxxxxx')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ maxSymbols: 3 });
    expect(missing.status).toBe(404);
  });

  it('the public list shows active plans only; deactivated plans stay for admins', async () => {
    const planCode = code();
    const id = String((await create(planCode)).body.data.id);
    const publicCodes = async () =>
      ((await request(app).get('/api/v1/plans')).body.data as { code: string }[]).map(
        (p) => p.code,
      );
    expect(await publicCodes()).toContain(planCode);
    expect((await request(app).get(`/api/v1/plans/${planCode.toLowerCase()}`)).status).toBe(200);

    const off = await request(app)
      .delete(`/api/v1/plans/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    expect(await publicCodes()).not.toContain(planCode);
    expect((await request(app).get(`/api/v1/plans/${planCode}`)).status).toBe(404);

    const all = await request(app)
      .get('/api/v1/plans/admin')
      .set('Authorization', `Bearer ${adminToken}`);
    expect((all.body.data as { code: string }[]).map((p) => p.code)).toContain(planCode);
    // Never deleted: invoices and subscriptions keep their plan.
    expect(await prisma.plan.count({ where: { id } })).toBe(1);
  });
});
