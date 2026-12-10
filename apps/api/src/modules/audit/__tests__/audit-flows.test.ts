import 'reflect-metadata';
import { LoggerFactory, RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';
import { AuditRepository } from '../audit.repository.js';
import { AuditService } from '../audit.service.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';
const BASE = '/api/v1/admin/audit-logs';

describe('audit log without a session', () => {
  it('needs sign-in', async () => {
    expect((await request(buildTestApp()).get(BASE)).status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('audit log with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  type Who = { id: string; email: string; auth: Record<string, string> };
  let admin: Who;
  let customer: Who;

  const signup = async (role: 'CUSTOMER' | 'ADMIN'): Promise<Who> => {
    const email = `audit-${randomUUID()}@example.com`;
    await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.update({ where: { email }, data: { role } });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('user-agent', 'audit-test')
      .send({ email, password: PASSWORD });
    return {
      id: user.id,
      email,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    admin = await signup('ADMIN');
    customer = await signup('CUSTOMER');
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [admin.id, customer.id] } } });
    await prisma.riskSettings.deleteMany({ where: { userId: customer.id } });
    await prisma.$disconnect();
  });

  it('is admin-only', async () => {
    expect((await request(app).get(BASE).set(customer.auth)).status).toBe(403);
  });

  it('records sign-ins with the IP and user agent, never the password', async () => {
    const res = await request(app)
      .get(BASE)
      .query({ action: 'LOGIN', actor: customer.email })
      .set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(1);
    const entry = res.body.data[0] as Record<string, unknown>;
    expect(entry).toMatchObject({
      action: 'LOGIN',
      entity: 'User',
      entityId: customer.id,
      actor: { id: customer.id, email: customer.email },
      meta: { userAgent: 'audit-test', twoFactor: false },
    });
    expect(entry['ip']).toMatch(/127\.0\.0\.1|::1/);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  it('records a risk change and filters by actor id and entity', async () => {
    await request(app)
      .put('/api/v1/risk/settings')
      .set(customer.auth)
      .send({
        riskPercent: '0.5',
        dailyLossLimitPct: '2',
        maxOpenTrades: 2,
        autoTradeStyles: ['DAY'],
      });
    const res = await request(app)
      .get(BASE)
      .query({ actor: customer.id, entity: 'RiskSettings' })
      .set(admin.auth);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      action: 'RISK_SETTINGS_UPDATE',
      meta: { riskPercent: '0.50', dailyLossLimitPct: '2.00' },
    });
    const none = await request(app)
      .get(BASE)
      .query({ actor: customer.id, from: '2099-01-01T00:00:00Z' })
      .set(admin.auth);
    expect(none.body.data).toHaveLength(0);
  });

  it('a failed write never breaks the action', async () => {
    const broken = new AuditRepository(prisma);
    broken.create = () => Promise.reject(new Error('db down'));
    const service = new AuditService(LoggerFactory.silent(), broken);
    await expect(
      service.record({ actorId: null, action: 'LOGIN', entity: 'User' }),
    ).resolves.toBeUndefined();
  });

  it('rejects an unknown action filter', async () => {
    const res = await request(app).get(BASE).query({ action: 'NOPE' }).set(admin.auth);
    expect(res.status).toBe(400);
  });
});
