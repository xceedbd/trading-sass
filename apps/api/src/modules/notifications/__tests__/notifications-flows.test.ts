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
const SECRET = 'webhook-secret-0123456789';
const ALERT_ENV = {
  TELEGRAM_BOT_TOKEN: '123:test',
  TELEGRAM_BOT_USERNAME: 'TestSignalsBot',
  TELEGRAM_WEBHOOK_SECRET: SECRET,
  VAPID_PUBLIC_KEY: 'BPublicKeyForTests',
};

/** Stands in for api.telegram.org: records sendMessage calls. */
class FakeTelegram {
  readonly messages: { chat_id: string; text: string }[] = [];
  readonly fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    this.messages.push(
      JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        chat_id: string;
        text: string;
      },
    );
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
  }) as typeof fetch;
}

describe('notifications without keys', () => {
  it('the webhook needs the secret', async () => {
    const app = buildTestApp();
    const hook = await request(app).post('/api/v1/notifications/telegram/webhook').send({});
    expect(hook.status).toBe(401);
  });
});

describe.runIf(Boolean(dbUrl))('notifications with MySQL', () => {
  let prisma: PrismaClient;
  let app: Express;
  let bare: Express;
  const telegram = new FakeTelegram();
  const emails: string[] = [];

  const signup = async (target: Express) => {
    const email = `notif-${randomUUID()}@example.com`;
    emails.push(email);
    await request(target).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      country: 'BD',
      acceptTerms: true,
      acceptRiskDisclosure: true,
      acceptPrivacyPolicy: true,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const login = await request(target)
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });
    return {
      id: user.id,
      auth: { Authorization: `Bearer ${String(login.body.data.accessToken)}` },
    };
  };
  const webhook = (body: unknown, secret = SECRET) =>
    request(app)
      .post('/api/v1/notifications/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', secret)
      .send(body as object);
  const start = (chatId: number, text: string) => ({
    update_id: 1,
    message: { message_id: 1, chat: { id: chatId, type: 'private' }, text },
  });

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    app = buildTestApp({
      prisma,
      mailer: new RecordingMailer(),
      env: ALERT_ENV,
      telegramFetch: telegram.fetchFn,
    });
    bare = buildTestApp({ prisma, mailer: new RecordingMailer() });
  });
  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } } });
    const ids = users.map((u) => u.id);
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: ids } } });
    await prisma.pushSubscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.updateMany({ where: { id: { in: ids } }, data: { telegramChatId: null } });
    await prisma.$disconnect();
  });

  it('reads defaults and saves preferences with quiet hours', async () => {
    const { auth } = await signup(app);
    const settings = await request(app).get('/api/v1/notifications/settings').set(auth);
    expect(settings.status).toBe(200);
    expect(settings.body.data).toMatchObject({
      preferences: { telegramEnabled: true, onNewSignal: true, quietHours: null },
      telegram: { available: true, linked: false },
      push: { publicKey: 'BPublicKeyForTests', subscriptions: 0 },
    });
    const prefs = {
      ...settings.body.data.preferences,
      onTradeClosed: false,
      quietHours: { from: '22:00', to: '06:00', timezone: 'Asia/Dhaka' },
    };
    const saved = await request(app).put('/api/v1/notifications/preferences').set(auth).send(prefs);
    expect(saved.status).toBe(200);
    expect(saved.body.data.preferences).toEqual(prefs);

    const bad = await request(app)
      .put('/api/v1/notifications/preferences')
      .set(auth)
      .send({ ...prefs, quietHours: { from: '22:00', to: '06:00', timezone: 'Nowhere/City' } });
    expect(bad.status).toBe(400);
  });

  it('links Telegram with a one-time deep link', async () => {
    const { id, auth } = await signup(app);
    const link = await request(app).post('/api/v1/notifications/telegram/link').set(auth);
    expect(link.status).toBe(201);
    const url = new URL(String(link.body.data.url));
    expect(url.origin + url.pathname).toBe('https://t.me/TestSignalsBot');
    const token = url.searchParams.get('start') ?? '';

    expect((await webhook(start(555, `/start ${token}`), 'wrong-secret-000000')).status).toBe(401);
    const chatId = 700_000 + Math.floor(Math.random() * 100_000);
    const linked = await webhook(start(chatId, `/start ${token}`));
    expect(linked.body.data).toEqual({ result: 'linked' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).telegramChatId).toBe(
      String(chatId),
    );
    expect(telegram.messages.at(-1)).toMatchObject({ chat_id: String(chatId) });

    // The token works once.
    const again = await webhook(start(chatId + 1, `/start ${token}`));
    expect(again.body.data).toEqual({ result: 'invalid_token' });
    expect(telegram.messages.at(-1)?.text).toContain('expired');
    expect((await webhook({ update_id: 2, edited_message: {} })).body.data).toEqual({
      result: 'ignored',
    });

    const settings = await request(app).get('/api/v1/notifications/settings').set(auth);
    expect(settings.body.data.telegram.linked).toBe(true);
    expect((await request(app).delete('/api/v1/notifications/telegram').set(auth)).status).toBe(
      204,
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).telegramChatId).toBeNull();
  });

  it('stores and removes browser push subscriptions', async () => {
    const { id, auth } = await signup(app);
    const endpoint = `https://push.example.com/${randomUUID()}`;
    const sub = { endpoint, keys: { p256dh: 'BKey', auth: 'secret' } };
    const saved = await request(app)
      .post('/api/v1/notifications/push/subscriptions')
      .set(auth)
      .send(sub);
    expect(saved.status).toBe(204);
    expect(await prisma.pushSubscription.count({ where: { userId: id } })).toBe(1);
    const insecure = await request(app)
      .post('/api/v1/notifications/push/subscriptions')
      .set(auth)
      .send({ ...sub, endpoint: 'http://push.example.com/x' });
    expect(insecure.status).toBe(400);
    const removed = await request(app)
      .delete('/api/v1/notifications/push/subscriptions')
      .set(auth)
      .send({ endpoint });
    expect(removed.status).toBe(204);
    expect(await prisma.pushSubscription.count({ where: { userId: id } })).toBe(0);
  });

  it('without keys: Telegram link and push are unavailable', async () => {
    const { auth } = await signup(bare);
    const link = await request(bare).post('/api/v1/notifications/telegram/link').set(auth);
    expect(link.status).toBe(503);
    expect(link.body.error.code).toBe('TELEGRAM_UNAVAILABLE');
    const push = await request(bare)
      .post('/api/v1/notifications/push/subscriptions')
      .set(auth)
      .send({ endpoint: 'https://push.example.com/a', keys: { p256dh: 'k', auth: 'a' } });
    expect(push.status).toBe(503);
    const list = await request(bare).get('/api/v1/notifications').set(auth);
    expect(list.body.data).toEqual([]);
  });
});
