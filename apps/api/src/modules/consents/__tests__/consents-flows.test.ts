import 'reflect-metadata';
import { RecordingMailer } from '@app/core';
import { DatabaseClient, type Prisma, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';
import { SETTING_DEFAULTS } from '../../settings/index.js';

const dbUrl = process.env['TEST_DATABASE_URL'];

describe.runIf(Boolean(dbUrl))('consents and eligibility with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let savedLegal: Prisma.JsonValue | undefined;

  beforeAll(async () => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({ prisma, mailer: new RecordingMailer() });
    savedLegal = (await prisma.appSetting.findUnique({ where: { key: 'LEGAL_VERSIONS' } }))?.value;
    await setLegal(SETTING_DEFAULTS.LEGAL_VERSIONS);
  });
  afterAll(async () => {
    if (savedLegal === undefined)
      await prisma.appSetting.deleteMany({ where: { key: 'LEGAL_VERSIONS' } });
    else await setLegal(savedLegal as Prisma.InputJsonValue);
    await prisma.$disconnect();
  });

  async function setLegal(value: Prisma.InputJsonValue): Promise<void> {
    await prisma.appSetting.upsert({
      where: { key: 'LEGAL_VERSIONS' },
      create: { key: 'LEGAL_VERSIONS', value },
      update: { value },
    });
  }

  const signUp = async (country = 'BD') => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `consent-${randomUUID()}@example.com`,
        password: 'Str0ng-passphrase',
        country,
        acceptTerms: true,
        acceptRiskDisclosure: true,
        acceptPrivacyPolicy: true,
      });
    return String(res.body.data.accessToken);
  };
  const get = (path: string, token: string) =>
    request(app).get(`/api/v1/consents${path}`).set('Authorization', `Bearer ${token}`);

  it('lists current document versions publicly', async () => {
    const res = await request(app).get('/api/v1/consents/documents');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      TERMS_OF_SERVICE: '0.1',
      RISK_DISCLOSURE: '0.1',
      PRIVACY_POLICY: '0.1',
    });
  });

  it('sign-up records all three documents, so a new user may subscribe', async () => {
    const token = await signUp();
    const me = await get('/me', token);
    expect(me.status).toBe(200);
    expect((me.body.data as { upToDate: boolean }[]).every((s) => s.upToDate)).toBe(true);
    const eligibility = await get('/eligibility', token);
    expect(eligibility.body.data).toEqual({ canSubscribe: true, reasons: [], missingConsents: [] });
  });

  it('a blocked country cannot subscribe', async () => {
    const token = await signUp('US');
    const res = await get('/eligibility', token);
    expect(res.body.data).toMatchObject({ canSubscribe: false, reasons: ['COUNTRY_BLOCKED'] });
  });

  it('a new document version must be accepted again (stale versions refused)', async () => {
    const token = await signUp();
    await setLegal({ ...SETTING_DEFAULTS.LEGAL_VERSIONS, TERMS_OF_SERVICE: '0.2' });
    try {
      const before = await get('/eligibility', token);
      expect(before.body.data).toEqual({
        canSubscribe: false,
        reasons: ['CONSENT_REQUIRED'],
        missingConsents: ['TERMS_OF_SERVICE'],
      });

      const accept = (version: string) =>
        request(app)
          .post('/api/v1/consents')
          .set('Authorization', `Bearer ${token}`)
          .set('User-Agent', 'vitest')
          .send({ type: 'TERMS_OF_SERVICE', version });
      const stale = await accept('0.1');
      expect(stale.status).toBe(409);
      expect(stale.body.error).toMatchObject({
        code: 'CONSENT_OUTDATED',
        details: { currentVersion: '0.2' },
      });

      const ok = await accept('0.2');
      expect(ok.status).toBe(201);
      expect(ok.body.data[0]).toMatchObject({
        type: 'TERMS_OF_SERVICE',
        acceptedVersion: '0.2',
        upToDate: true,
      });
      expect((await get('/eligibility', token)).body.data.canSubscribe).toBe(true);
    } finally {
      await setLegal(SETTING_DEFAULTS.LEGAL_VERSIONS);
    }
  });

  it('consent routes need a signed-in user, except the document list', async () => {
    expect((await request(app).get('/api/v1/consents/me')).status).toBe(401);
    expect((await request(app).post('/api/v1/consents').send({})).status).toBe(401);
  });
});
