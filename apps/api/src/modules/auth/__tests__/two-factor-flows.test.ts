import 'reflect-metadata';
import { FixedClock, RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';
import { Totp } from '../services/totp.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

describe.runIf(Boolean(dbUrl))('two-factor auth with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let clock: FixedClock;

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    clock = new FixedClock('2026-12-09T12:00:00Z');
    app = buildTestApp({ prisma, clock, mailer: new RecordingMailer() });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const code = (secret: string, offsetSteps = 0) =>
    Totp.codeAt(secret, Totp.stepAt(clock.now()) + offsetSteps);

  /** Registers a user and returns their email and access token. */
  const signUp = async () => {
    const email = `tfa-${randomUUID()}@example.com`;
    const res = await request(app).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    return { email, token: String(res.body.data.accessToken) };
  };
  const post = (path: string, token: string, body: object = {}) =>
    request(app)
      .post(`/api/v1/auth/2fa/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const login = (email: string, totpCode?: string) =>
    request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, ...(totpCode === undefined ? {} : { totpCode }) });

  /** Sets up and enables 2FA, returning the secret. */
  const enable = async (token: string): Promise<string> => {
    const setup = await post('setup', token);
    expect(setup.status).toBe(200);
    const secret = String(setup.body.data.secret);
    const res = await post('enable', token, { code: code(secret) });
    expect(res.status).toBe(200);
    return secret;
  };

  it('setup returns a secret and QR link, and stores the seed encrypted', async () => {
    const { email, token } = await signUp();
    const res = await post('setup', token);
    expect(res.body.data.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(res.body.data.otpauthUrl).toContain(encodeURIComponent(email));
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.twoFactorEnabled).toBe(false);
    expect(user.twoFactorSecret?.startsWith('v1:')).toBe(true);
    expect(user.twoFactorSecret).not.toContain(String(res.body.data.secret));
  });

  it('enable needs setup first and a valid code', async () => {
    const { token } = await signUp();
    expect((await post('enable', token, { code: '123456' })).status).toBe(409);
    const setup = await post('setup', token);
    const wrong = await post('enable', token, { code: '000000' });
    expect(wrong.status).toBe(401);
    const ok = await post('enable', token, { code: code(String(setup.body.data.secret)) });
    expect(ok.status).toBe(200);
    expect(ok.body.data.twoFactorEnabled).toBe(true);
    expect((await post('setup', token)).status).toBe(409);
  });

  it('login then needs a code, and each code works only once', async () => {
    const { email, token } = await signUp();
    const secret = await enable(token);

    const missing = await login(email);
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('TWO_FACTOR_REQUIRED');
    expect((await login(email, '000000')).status).toBe(401);

    // The enabling code's step is used; the next step's code works once.
    expect((await login(email, code(secret))).status).toBe(401);
    clock.advance(30_000);
    const fresh = code(secret);
    expect((await login(email, fresh)).status).toBe(200);
    expect((await login(email, fresh)).status).toBe(401);
  });

  it('disable needs the password and a fresh code', async () => {
    const { email, token } = await signUp();
    const secret = await enable(token);
    clock.advance(30_000);
    const wrongPassword = await post('disable', token, { code: code(secret), password: 'nope' });
    expect(wrongPassword.status).toBe(401);
    const res = await post('disable', token, { code: code(secret), password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.twoFactorEnabled).toBe(false);
    expect((await login(email)).status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.twoFactorSecret).toBeNull();
    expect((await post('disable', token, { code: '123456', password: PASSWORD })).status).toBe(409);
  });

  it('2FA routes need a signed-in user', async () => {
    expect((await request(app).post('/api/v1/auth/2fa/setup')).status).toBe(401);
  });
});
