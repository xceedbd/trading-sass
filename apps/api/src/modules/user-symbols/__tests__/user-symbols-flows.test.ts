import 'reflect-metadata';
import { RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe('my symbols without a session', () => {
  it('needs sign-in', async () => {
    const res = await request(buildTestApp()).get('/api/v1/me/symbols');
    expect(res.status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('my symbols with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  const planIds: string[] = [];
  const symbolIds: string[] = [];
  const emails: string[] = [];

  const signup = async () => {
    const email = `mysym-${randomUUID()}@example.com`;
    emails.push(email);
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };
  const plan = async (maxSymbols: number) => {
    const p = await prisma.plan.create({
      data: {
        code: `MS_${randomUUID().slice(0, 8).toUpperCase()}`,
        name: `Max ${String(maxSymbols)}`,
        priceUsd: new Prisma.Decimal('49.00'),
        maxSymbols,
        allowedStyles: ['DAY', 'SWING'],
        sortOrder: 970,
      },
    });
    planIds.push(p.id);
    return p.id;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    for (let i = 0; i < 3; i++) {
      const name = `MS${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      const s = await prisma.symbol.create({
        data: {
          name,
          assetClass: 'FX',
          digits: 5,
          pipSize: '0.0001',
          contractSize: '100000',
          feedSymbol: `${name}m`,
          sortOrder: 970 + i,
        },
      });
      symbolIds.push(s.id);
    }
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.userSymbol.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.symbol.deleteMany({ where: { id: { in: symbolIds } } });
    await prisma.$disconnect();
  });

  it('without a subscription: empty selection, saving needs payment', async () => {
    const { auth } = await signup();
    const mine = await request(app).get('/api/v1/me/symbols').set(auth);
    expect(mine.status).toBe(200);
    expect(mine.body.data).toEqual({ active: false, plan: null, mustChoose: false, symbols: [] });
    const save = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({ symbols: [{ symbolId: symbolIds[0], styles: ['DAY'] }] });
    expect(save.status).toBe(402);
  });

  it('chooses symbols within the plan, cannot exceed it, then picks what to keep after a downgrade', async () => {
    const [a, b, c] = symbolIds as [string, string, string];
    const { id, auth } = await signup();
    await prisma.subscription.create({
      data: { userId: id, planId: await plan(2), status: 'ACTIVE' },
    });

    const save = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({
        symbols: [
          { symbolId: a, styles: ['DAY'] },
          { symbolId: b, styles: ['DAY', 'SWING'] },
        ],
      });
    expect(save.status).toBe(200);
    expect(save.body.data.plan).toMatchObject({ maxSymbols: 2 });
    expect(save.body.data.symbols).toHaveLength(2);
    expect(save.body.data.symbols[0]).toMatchObject({ symbolId: a, entitled: true });
    expect(String(save.body.data.symbols[0].name)).toMatch(/^MS/);

    const tooMany = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({ symbols: [a, b, c].map((symbolId) => ({ symbolId, styles: ['DAY'] })) });
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('SYMBOL_LIMIT');

    const scalp = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({ symbols: [{ symbolId: a, styles: ['SCALP'] }] });
    expect(scalp.status).toBe(422);
    expect(scalp.body.error.details.issues).toEqual([{ symbolId: a, reason: 'STYLE_NOT_IN_PLAN' }]);

    const duplicate = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({
        symbols: [
          { symbolId: a, styles: ['DAY'] },
          { symbolId: a, styles: ['SWING'] },
        ],
      });
    expect(duplicate.status).toBe(400);

    // Downgrade to a 1-symbol plan: the oldest pick stays, the user must choose.
    await prisma.subscription.updateMany({
      where: { userId: id },
      data: { planId: await plan(1) },
    });
    const over = await request(app).get('/api/v1/me/symbols').set(auth);
    expect(over.body.data.mustChoose).toBe(true);
    expect(
      over.body.data.symbols.map((s: { symbolId: string; entitled: boolean }) => [
        s.symbolId,
        s.entitled,
      ]),
    ).toEqual([
      [a, true],
      [b, false],
    ]);

    const keep = await request(app)
      .put('/api/v1/me/symbols')
      .set(auth)
      .send({ symbols: [{ symbolId: b, styles: ['SWING'] }] });
    expect(keep.status).toBe(200);
    expect(keep.body.data).toMatchObject({
      mustChoose: false,
      symbols: [{ symbolId: b, styles: ['SWING'], activeStyles: ['SWING'], entitled: true }],
    });
  });
});
