import 'reflect-metadata';
import {
  BrokerAuthError,
  type BrokerAccountInfo,
  type BrokerAccountStatus,
  type IBrokerGateway,
  type ProvisionAccountRequest,
  type ProvisionResult,
} from '@app/broker-gateway';
import { LoggerFactory, RecordingMailer } from '@app/core';
import { DatabaseClient, Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';
const BROKER_PASSWORD = 'MT-secret-9f8e7d';

/** Stands in for MetaApi; scripted per test. */
class FakeBroker implements IBrokerGateway {
  readonly provider = 'METAAPI' as const;
  readonly provisions: ProvisionAccountRequest[] = [];
  readonly removed: string[] = [];
  readonly deployed: string[] = [];
  next: (ProvisionResult | Error)[] = [];
  status: BrokerAccountStatus['state'] = 'DEPLOYED';
  connection: BrokerAccountStatus['connectionStatus'] = 'CONNECTED';
  info: BrokerAccountInfo = {
    broker: 'Exness Technologies Ltd',
    server: 'Exness-MT5Trial8',
    currency: 'USD',
    balance: '1000',
    equity: '1012.5',
    margin: '0',
    freeMargin: '1012.5',
    leverage: 200,
    tradeAllowed: true,
    type: 'ACCOUNT_TRADE_MODE_DEMO',
  };

  provisionAccount(req: ProvisionAccountRequest): Promise<ProvisionResult> {
    this.provisions.push(req);
    const next = this.next.shift() ?? {
      status: 'created',
      providerAccountId: `ma-${randomUUID()}`,
    };
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  }
  deployAccount(id: string): Promise<void> {
    this.deployed.push(id);
    return Promise.resolve();
  }
  undeployAccount(): Promise<void> {
    return Promise.resolve();
  }
  removeAccount(id: string): Promise<void> {
    this.removed.push(id);
    return Promise.resolve();
  }
  getAccountStatus(id: string): Promise<BrokerAccountStatus> {
    return Promise.resolve({
      providerAccountId: id,
      state: this.status,
      connectionStatus: this.connection,
      region: 'london',
    });
  }
  getAccountInfo(): Promise<BrokerAccountInfo> {
    return Promise.resolve(this.info);
  }
  getCandles(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  getPrice(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}

describe('broker accounts without a session or gateway', () => {
  it('needs sign-in', async () => {
    expect((await request(buildTestApp()).get('/api/v1/broker-accounts')).status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('broker accounts with MySQL', () => {
  let prisma: PrismaClient;
  const planIds: string[] = [];
  const emails: string[] = [];
  const logs: string[] = [];
  const logger = LoggerFactory.create({
    level: 'debug',
    destination: new Writable({
      write(chunk: Buffer, _enc, done) {
        logs.push(chunk.toString());
        done();
      },
    }),
  });

  const appWith = (broker: IBrokerGateway | null) =>
    buildTestApp({ prisma, mailer: new RecordingMailer(), brokerGateway: broker, logger });

  const signup = async (app: Express, maxBrokerAccounts: number | null) => {
    const email = `broker-${randomUUID()}@example.com`;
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
    if (maxBrokerAccounts !== null) {
      const plan = await prisma.plan.create({
        data: {
          code: `BA_${randomUUID().slice(0, 8).toUpperCase()}`,
          name: 'Broker test',
          priceUsd: new Prisma.Decimal('49.00'),
          maxSymbols: 5,
          maxBrokerAccounts,
          allowedStyles: ['DAY'],
          sortOrder: 980,
        },
      });
      planIds.push(plan.id);
      await prisma.subscription.create({
        data: { userId: user.id, planId: plan.id, status: 'ACTIVE' },
      });
    }
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };
  const connectBody = (login = '12345678') => ({
    platform: 'MT5',
    server: 'Exness-MT5Trial8',
    login,
    password: BROKER_PASSWORD,
    label: 'Demo',
  });

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
  });
  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.brokerAccount.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.$disconnect();
  });

  it('connects, syncs and removes without ever keeping or logging the password', async () => {
    const broker = new FakeBroker();
    const app = appWith(broker);
    const user = await signup(app, 1);

    const created = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ status: 'DEPLOYING', login: '12345678' });
    expect(broker.provisions[0]).toMatchObject({ platform: 'mt5', password: BROKER_PASSWORD });
    expect(broker.deployed).toHaveLength(1);

    const synced = await request(app)
      .post(`/api/v1/broker-accounts/${String(created.body.data.id)}/refresh`)
      .set(user.auth);
    expect(synced.body.data).toMatchObject({
      status: 'CONNECTED',
      accessType: 'TRADING',
      isDemo: true,
      currency: 'USD',
      balance: '1000.00',
      equity: '1012.50',
      leverage: 200,
    });

    // Second account is over the plan limit; the same one again is a conflict.
    const over = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody('999001'));
    expect(over.status).toBe(422);
    const again = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(again.status).toBe(409);

    const row = await prisma.brokerAccount.findFirstOrThrow({ where: { userId: user.id } });
    expect(JSON.stringify(row)).not.toContain(BROKER_PASSWORD);
    expect(logs.join('')).not.toContain(BROKER_PASSWORD);
    expect(JSON.stringify(created.body)).not.toContain(BROKER_PASSWORD);

    const removed = await request(app).delete(`/api/v1/broker-accounts/${row.id}`).set(user.auth);
    expect(removed.status).toBe(204);
    expect(broker.removed).toEqual([row.providerAccountId]);
    expect((await request(app).get('/api/v1/broker-accounts').set(user.auth)).body.data).toEqual(
      [],
    );

    // Reconnecting the same login reuses the row with a new provider request id.
    const back = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(back.status).toBe(201);
    expect(back.body.data.id).toBe(row.id);
    expect(broker.provisions[1]?.requestId).not.toBe(broker.provisions[0]?.requestId);
  });

  it('investor password connects read-only and turns auto trading off', async () => {
    const broker = new FakeBroker();
    broker.info = { ...broker.info, tradeAllowed: false, type: 'ACCOUNT_TRADE_MODE_REAL' };
    const app = appWith(broker);
    const user = await signup(app, 2);
    const created = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    await prisma.brokerAccount.update({
      where: { id: created.body.data.id as string },
      data: { autoTradeEnabled: true },
    });
    const synced = await request(app)
      .post(`/api/v1/broker-accounts/${String(created.body.data.id)}/refresh`)
      .set(user.auth);
    expect(synced.body.data).toMatchObject({
      accessType: 'READONLY',
      isDemo: false,
      autoTradeEnabled: false,
    });
  });

  it('keeps asking while the broker is detected, then resumes with the same request id', async () => {
    const broker = new FakeBroker();
    broker.next = [
      { status: 'pending', retryAfterSeconds: 5 },
      { status: 'pending', retryAfterSeconds: 5 },
      { status: 'pending', retryAfterSeconds: 5 },
    ];
    const app = appWith(broker);
    const user = await signup(app, 1);
    const first = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(first.status).toBe(202);
    expect(first.body.data.status).toBe('PENDING');
    expect(broker.provisions).toHaveLength(3);

    const second = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(second.status).toBe(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(new Set(broker.provisions.map((p) => p.requestId)).size).toBe(1);
  });

  it('a rejected login leaves nothing behind; no plan, no connection; no gateway, 503', async () => {
    const broker = new FakeBroker();
    broker.next = [new BrokerAuthError()];
    const app = appWith(broker);
    const user = await signup(app, 1);
    const rejected = await request(app)
      .post('/api/v1/broker-accounts')
      .set(user.auth)
      .send(connectBody());
    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('BROKER_AUTH_FAILED');
    expect((await request(app).get('/api/v1/broker-accounts').set(user.auth)).body.data).toEqual(
      [],
    );
    // The failed attempt doesn't use up the plan's one account.
    expect(
      (await request(app).post('/api/v1/broker-accounts').set(user.auth).send(connectBody('555')))
        .status,
    ).toBe(201);

    const free = await signup(app, null);
    expect(
      (await request(app).post('/api/v1/broker-accounts').set(free.auth).send(connectBody()))
        .status,
    ).toBe(402);

    const off = appWith(null);
    const offUser = await signup(off, 1);
    expect(
      (await request(off).post('/api/v1/broker-accounts').set(offUser.auth).send(connectBody()))
        .status,
    ).toBe(503);
    expect(logs.join('')).not.toContain(BROKER_PASSWORD);
  });
});
