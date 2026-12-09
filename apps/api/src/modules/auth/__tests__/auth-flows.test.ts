import 'reflect-metadata';
import { FixedClock, RecordingMailer } from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../../../__tests__/test-app.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const PASSWORD = 'Str0ng-passphrase';

/** Every auth flow against a real MySQL database (runs when TEST_DATABASE_URL is set). */
describe.runIf(Boolean(dbUrl))('auth flows with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let clock: FixedClock;
  const mailer = new RecordingMailer();

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    clock = new FixedClock('2026-12-09T12:00:00Z');
    app = buildTestApp({ prisma, mailer, clock });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const newEmail = () => `user-${randomUUID()}@example.com`;
  const cookieOf = (res: request.Response): string => {
    const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const cookie = raw.find((c) => c.startsWith('refresh_token='));
    if (cookie === undefined) throw new Error('no refresh cookie');
    return cookie.split(';')[0] ?? '';
  };
  const tokenFromMail = (email: string): string => {
    const text = mailer.lastTo(email)?.text ?? '';
    const token = /token=([A-Za-z0-9_-]+)/.exec(text)?.[1];
    if (token === undefined) throw new Error(`no token mailed to ${email}`);
    return token;
  };
  const register = (email: string) =>
    request(app).post('/api/v1/auth/register').set('User-Agent', 'vitest').send({
      email,
      password: PASSWORD,
      name: 'Test User',
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
  const login = (email: string, password = PASSWORD) =>
    request(app).post('/api/v1/auth/login').send({ email, password });
  const refresh = (cookie: string) =>
    request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);

  it('registers, stores consents, sets a secure cookie and mails a verification link', async () => {
    const email = newEmail();
    const res = await register(email.toUpperCase());
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({
      email,
      role: 'CUSTOMER',
      status: 'PENDING_VERIFICATION',
      emailVerified: false,
    });
    expect(res.body.data.expiresIn).toBe(900);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { consents: true, sessions: true },
    });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.consents.map((c) => c.type).sort()).toEqual([
      'PRIVACY_POLICY',
      'RISK_DISCLOSURE',
      'TERMS_OF_SERVICE',
    ]);
    expect(user.sessions).toHaveLength(1);
    expect(user.sessions[0]?.userAgent).toBe('vitest');
    // Only the HMAC is stored, never the raw refresh token.
    expect(cookieOf(res)).not.toContain(user.sessions[0]?.refreshTokenHash ?? '-');
    expect(mailer.lastTo(email)?.subject).toBe('Confirm your email address');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${String(res.body.data.accessToken)}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(email);
  });

  it('rejects a duplicate email', async () => {
    const email = newEmail();
    expect((await register(email)).status).toBe(201);
    const again = await register(email);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('logs in with the right password only, with the same error for unknown emails', async () => {
    const email = newEmail();
    await register(email);
    const wrong = await login(email, 'Wrong-password-1');
    const unknown = await login(newEmail());
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(unknown.body.error.message).toBe(wrong.body.error.message);

    const ok = await login(email);
    expect(ok.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.lastLoginAt).not.toBeNull();
  });

  it('rotates refresh tokens and revokes the session when an old token is reused', async () => {
    const email = newEmail();
    const first = cookieOf(await register(email));
    const r1 = await refresh(first);
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toEqual(expect.any(String));
    const second = cookieOf(r1);
    expect(second).not.toBe(first);

    const reused = await refresh(first);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('INVALID_TOKEN');
    // The theft response kills the whole session, so the newest token stops working too.
    expect((await refresh(second)).status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const email = newEmail();
    const cookie = cookieOf(await register(email));
    const out = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect((await refresh(cookie)).status).toBe(401);
  });

  it('expired access tokens are rejected', async () => {
    const localClock = new FixedClock('2026-12-09T12:00:00Z');
    const local = buildTestApp({ prisma, mailer, clock: localClock });
    const res = await request(local).post('/api/v1/auth/register').send({
      email: newEmail(),
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    localClock.advance(16 * 60_000);
    const me = await request(local)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${String(res.body.data.accessToken)}`);
    expect(me.status).toBe(401);
  });

  it('verifies the email once with the mailed token', async () => {
    const email = newEmail();
    await register(email);
    const token = tokenFromMail(email);
    const res = await request(app).post('/api/v1/auth/verify-email').send({ token });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ACTIVE', emailVerified: true });
    const again = await request(app).post('/api/v1/auth/verify-email').send({ token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_TOKEN');
  });

  it('resend-verification voids the previous link', async () => {
    const email = newEmail();
    const reg = await register(email);
    const oldToken = tokenFromMail(email);
    const resend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${String(reg.body.data.accessToken)}`);
    expect(resend.status).toBe(202);
    const newToken = tokenFromMail(email);
    expect(newToken).not.toBe(oldToken);
    expect(
      (await request(app).post('/api/v1/auth/verify-email').send({ token: oldToken })).status,
    ).toBe(400);
    expect(
      (await request(app).post('/api/v1/auth/verify-email').send({ token: newToken })).status,
    ).toBe(200);
  });

  it('resets the password, signs out every device and works once', async () => {
    const email = newEmail();
    const cookie = cookieOf(await register(email));

    const sentBefore = mailer.sent.length;
    const unknown = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: newEmail() });
    expect(unknown.status).toBe(202);
    expect(mailer.sent.length).toBe(sentBefore); // nothing to send, same answer

    expect((await request(app).post('/api/v1/auth/forgot-password').send({ email })).status).toBe(
      202,
    );
    expect(mailer.lastTo(email)?.subject).toBe('Reset your password');
    const token = tokenFromMail(email);

    const newPassword = 'N3w-passphrase!';
    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: newPassword });
    expect(reset.status).toBe(200);
    expect((await refresh(cookie)).status).toBe(401);
    expect((await login(email)).status).toBe(401);
    expect((await login(email, newPassword)).status).toBe(200);

    const reuse = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'An0ther-passphrase' });
    expect(reuse.status).toBe(400);
  });

  it('expired reset links are rejected', async () => {
    const localClock = new FixedClock('2026-12-09T12:00:00Z');
    const local = buildTestApp({ prisma, mailer, clock: localClock });
    const email = newEmail();
    await register(email);
    await request(local).post('/api/v1/auth/forgot-password').send({ email });
    const token = tokenFromMail(email);
    localClock.advance(61 * 60_000);
    const res = await request(local)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'N3w-passphrase!' });
    expect(res.status).toBe(400);
  });

  it('suspended accounts cannot log in or refresh', async () => {
    const email = newEmail();
    const cookie = cookieOf(await register(email));
    await prisma.user.update({ where: { email }, data: { status: 'SUSPENDED' } });
    const res = await login(email);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
    expect((await refresh(cookie)).status).toBe(401);
  });

  it('accounts with 2FA on are asked for the code', async () => {
    const email = newEmail();
    await register(email);
    await prisma.user.update({ where: { email }, data: { twoFactorEnabled: true } });
    const res = await login(email);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TWO_FACTOR_REQUIRED');
  });
});
