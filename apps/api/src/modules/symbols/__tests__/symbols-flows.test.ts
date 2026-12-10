import 'reflect-metadata';
import { LoggerFactory, RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditRepository } from '../../audit/audit.repository.js';
import { AuditService } from '../../audit/audit.service.js';
import { buildTestApp } from '../../../__tests__/test-app.js';
import { SymbolMapsRepository, SymbolsRepository } from '../symbols.repository.js';
import { SymbolsService } from '../symbols.service.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe.runIf(Boolean(dbUrl))('symbols with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let adminToken: string;
  let customerToken: string;
  const createdIds: string[] = [];

  const userToken = async (role: 'CUSTOMER' | 'ADMIN'): Promise<string> => {
    const email = `symbols-${randomUUID()}@example.com`;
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
  const name = () => `T${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
  const create = async (symbolName = name(), extra: Record<string, unknown> = {}) => {
    const res = await request(app)
      .post('/api/v1/symbols')
      .set(as(adminToken))
      .send({
        name: symbolName.toLowerCase(),
        description: 'Test symbol',
        assetClass: 'FX',
        digits: 5,
        pipSize: '0.0001',
        contractSize: 100000,
        feedSymbol: `${symbolName}m`,
        sortOrder: 900,
        ...extra,
      });
    if (res.status === 201) createdIds.push(String(res.body.data.id));
    return res;
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    adminToken = await userToken('ADMIN');
    customerToken = await userToken('CUSTOMER');
  });
  afterAll(async () => {
    await prisma.symbol.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.$disconnect();
  });

  it('admins create symbols; names are unique and upper-case; decimals stay exact', async () => {
    const symbolName = name();
    const res = await create(symbolName);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: symbolName,
      assetClass: 'FX',
      pipSize: '0.0001',
      contractSize: '100000',
      feedSymbol: `${symbolName}m`,
      isActive: true,
    });
    expect((await create(symbolName)).status).toBe(409);
    expect((await create(name(), { assetClass: 'STOCKS' })).status).toBe(400);
    expect((await create('X$Y')).status).toBe(400);
  });

  it('only admins manage symbols; anyone can list the active ones', async () => {
    const created = await create();
    const asCustomer = await request(app)
      .post('/api/v1/symbols')
      .set(as(customerToken))
      .send({ name: name() });
    expect(asCustomer.status).toBe(403);
    expect((await request(app).get('/api/v1/symbols/admin').set(as(customerToken))).status).toBe(
      403,
    );

    const list = await request(app).get('/api/v1/symbols');
    expect(list.status).toBe(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toContain(created.body.data.id);
    expect(list.body.data.map((s: { name: string }) => s.name)).toContain('XAUUSD');
  });

  it('admins edit fields but never the name; deactivated symbols leave the public list', async () => {
    const created = await create();
    const id = String(created.body.data.id);
    const res = await request(app)
      .patch(`/api/v1/symbols/${id}`)
      .set(as(adminToken))
      .send({ digits: 3, pipSize: '0.01', name: 'HACKED' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: created.body.data.name,
      digits: 3,
      pipSize: '0.01',
    });
    expect(
      (await request(app).patch(`/api/v1/symbols/${id}`).set(as(adminToken)).send({})).status,
    ).toBe(400);

    const off = await request(app).delete(`/api/v1/symbols/${id}`).set(as(adminToken));
    expect(off.body.data.isActive).toBe(false);
    const list = await request(app).get('/api/v1/symbols');
    expect(list.body.data.map((s: { id: string }) => s.id)).not.toContain(id);
    const all = await request(app).get('/api/v1/symbols/admin').set(as(adminToken));
    expect(all.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({
      isActive: false,
    });
  });

  it('symbol maps: one row per broker server, replaced on save, removable', async () => {
    const id = String((await create()).body.data.id);
    const path = `/api/v1/symbols/${id}/maps`;
    const first = await request(app)
      .put(path)
      .set(as(adminToken))
      .send({ brokerServer: 'Exness-MT5Real8', brokerSymbol: 'EURUSDm' });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      brokerSymbol: 'EURUSDm',
      minLot: '0.01',
      maxLot: '100.00',
      lotStep: '0.01',
      stopsLevelPts: 0,
    });
    const replaced = await request(app).put(path).set(as(adminToken)).send({
      brokerServer: 'Exness-MT5Real8',
      brokerSymbol: 'EURUSDc',
      minLot: '0.1',
      maxLot: 50,
      lotStep: '0.1',
      stopsLevelPts: 20,
    });
    expect(replaced.body.data.id).toBe(first.body.data.id);
    expect(replaced.body.data).toMatchObject({
      brokerSymbol: 'EURUSDc',
      minLot: '0.10',
      stopsLevelPts: 20,
    });

    const bad = await request(app)
      .put(path)
      .set(as(adminToken))
      .send({ brokerServer: 'X-Demo', brokerSymbol: 'EURUSD', minLot: '5', maxLot: '1' });
    expect(bad.status).toBe(400);

    const maps = await request(app).get(path).set(as(adminToken));
    expect(maps.body.data).toHaveLength(1);

    const otherId = String((await create()).body.data.id);
    const wrongSymbol = await request(app)
      .delete(`/api/v1/symbols/${otherId}/maps/${String(first.body.data.id)}`)
      .set(as(adminToken));
    expect(wrongSymbol.status).toBe(404);
    const removed = await request(app)
      .delete(`${path}/${String(first.body.data.id)}`)
      .set(as(adminToken));
    expect(removed.status).toBe(204);
    expect((await request(app).get(path).set(as(adminToken))).body.data).toHaveLength(0);
  });

  it('specFor gives the broker name and lot rules, with defaults when unmapped', async () => {
    const id = String((await create()).body.data.id);
    await request(app).put(`/api/v1/symbols/${id}/maps`).set(as(adminToken)).send({
      brokerServer: 'Broker-Live',
      brokerSymbol: 'EURUSD.pro',
      lotStep: '0.01',
      minLot: '0.01',
    });
    const service = new SymbolsService(
      LoggerFactory.silent(),
      new SymbolsRepository(prisma),
      new SymbolMapsRepository(prisma),
      new AuditService(LoggerFactory.silent(), new AuditRepository(prisma)),
    );
    const mapped = await service.specFor(id, 'Broker-Live');
    expect(mapped).toMatchObject({ brokerSymbol: 'EURUSD.pro', mapped: true });
    expect(mapped.lotStep.toFixed(2)).toBe('0.01');
    const unmapped = await service.specFor(id, 'Other-Server');
    expect(unmapped).toMatchObject({ mapped: false, stopsLevelPts: 0 });
    expect(unmapped.brokerSymbol).toBe(unmapped.symbol);
  });
});
