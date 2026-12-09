import {
  ExternalServiceError,
  FixedClock,
  LoggerFactory,
  QUEUE_NAMES,
  RecordingJobQueue,
  type ChannelTarget,
  type DeliveryResult,
  type INotificationChannel,
  type NotificationMessage,
} from '@app/core';
import { DatabaseClient, type PrismaClient } from '@app/database';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '../notification-policy.js';
import { NotificationSender } from '../notification-sender.js';
import { NotificationRepository } from '../notification.repository.js';
import { Notifier } from '../notifier.js';

const dbUrl = process.env['TEST_DATABASE_URL'];
const logger = LoggerFactory.silent();

class FakeChannel implements INotificationChannel {
  readonly sent: { target: ChannelTarget; message: NotificationMessage }[] = [];
  next: (DeliveryResult | Error)[] = [];
  constructor(readonly channel: 'TELEGRAM' | 'WEB_PUSH') {}
  send(target: ChannelTarget, message: NotificationMessage): Promise<DeliveryResult> {
    const result = this.next.shift() ?? 'sent';
    if (result instanceof Error) return Promise.reject(result);
    this.sent.push({ target, message });
    return Promise.resolve(result);
  }
}

describe.runIf(Boolean(dbUrl))('Notifier + NotificationSender with MySQL', () => {
  let prisma: PrismaClient;
  let repo: NotificationRepository;
  const clock = new FixedClock('2026-12-09T06:00:00Z');
  const userIds: string[] = [];
  const symbolIds: string[] = [];
  const configIds: string[] = [];

  const user = async (telegramChatId: string | null, pushEndpoints: string[] = []) => {
    const u = await prisma.user.create({
      data: {
        email: `notify-${randomUUID()}@example.com`,
        passwordHash: 'x',
        telegramChatId,
        pushSubscriptions: {
          create: pushEndpoints.map((endpoint) => ({ endpoint, p256dh: 'p', auth: 'a' })),
        },
      },
    });
    userIds.push(u.id);
    return u.id;
  };
  const setup = () => {
    const jobs = new RecordingJobQueue();
    const telegram = new FakeChannel('TELEGRAM');
    const push = new FakeChannel('WEB_PUSH');
    return {
      jobs,
      telegram,
      push,
      notifier: new Notifier(logger, clock, repo, jobs),
      sender: new NotificationSender(logger, clock, repo, [telegram, push]),
    };
  };
  const event = (userId: string) => ({
    userId,
    type: 'BILLING' as const,
    title: 'Payment received',
    body: 'Your plan is active.',
    url: 'https://app.example/billing',
  });

  beforeAll(() => {
    prisma = DatabaseClient.create({ url: dbUrl ?? '' });
    repo = new NotificationRepository(prisma);
  });
  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.signal.deleteMany({ where: { symbolId: { in: symbolIds } } });
    await prisma.engineConfig.deleteMany({ where: { id: { in: configIds } } });
    await prisma.symbol.deleteMany({ where: { id: { in: symbolIds } } });
    await prisma.$disconnect();
  });

  it('stores an in-app record and queues one job per reachable channel', async () => {
    const { jobs, notifier, sender, telegram, push } = setup();
    const id = await user(`chat-${randomUUID()}`, [`https://push.example/${randomUUID()}`]);
    const result = await notifier.notify(event(id));
    expect(result.created).toBe(true);
    expect(result.queued).toHaveLength(2);
    expect(jobs.jobs.map((j) => [j.queue, j.jobId])).toEqual(
      result.queued.map((n) => [QUEUE_NAMES.NOTIFICATIONS, `notify:${n}`]),
    );
    const rows = await prisma.notification.findMany({
      where: { userId: id },
      orderBy: { channel: 'asc' },
    });
    expect(rows.map((r) => [r.channel, r.status])).toEqual([
      ['TELEGRAM', 'QUEUED'],
      ['WEB_PUSH', 'QUEUED'],
      ['IN_APP', 'SENT'],
    ]);

    for (const job of jobs.jobs) {
      const data = job.data as { notificationId: string; url: string };
      await expect(sender.send(data.notificationId, data.url)).resolves.toBe('sent');
      // A retried job for a finished row sends nothing again.
      await expect(sender.send(data.notificationId, data.url)).resolves.toBe('skipped');
    }
    expect(telegram.sent).toHaveLength(1);
    expect(push.sent[0]?.message).toEqual({
      title: 'Payment received',
      body: 'Your plan is active.',
      url: 'https://app.example/billing',
    });
  });

  it('a signal alert is recorded once per user', async () => {
    const { notifier } = setup();
    const id = await user(null);
    const name = `NT${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const symbol = await prisma.symbol.create({
      data: {
        name,
        assetClass: 'FX',
        digits: 1,
        pipSize: '1',
        contractSize: '1',
        feedSymbol: name,
      },
    });
    const config = await prisma.engineConfig.create({
      data: { style: 'DAY', version: 970_000 + Math.floor(Math.random() * 9_999), params: {} },
    });
    symbolIds.push(symbol.id);
    configIds.push(config.id);
    const signal = await prisma.signal.create({
      data: {
        symbolId: symbol.id,
        engineConfigId: config.id,
        style: 'DAY',
        direction: 'BUY',
        entryLow: '1',
        entryHigh: '1',
        entry: '1',
        stopLoss: '0.5',
        takeProfit1: '2',
        takeProfitFinal: '3',
        riskReward: '4',
        score: 80,
        confluenceCount: 3,
        confluences: [],
        timeframes: {},
        analysisSnapshot: {},
        dedupeKey: `${name}|test`,
        expiresAt: new Date('2026-12-10T00:00:00Z'),
      },
    });
    const e = { ...event(id), type: 'SIGNAL_NEW' as const, signalId: signal.id };
    expect((await notifier.notify(e)).created).toBe(true);
    expect((await notifier.notify(e)).created).toBe(false);
  });

  it('quiet hours keep the in-app record but send nothing', async () => {
    const { jobs, notifier } = setup();
    const id = await user(`chat-${randomUUID()}`);
    await repo.savePreferences(id, {
      ...DEFAULT_PREFERENCES,
      quietHours: { from: '05:00', to: '07:00', timezone: 'UTC' },
    });
    const result = await notifier.notify(event(id));
    expect(result).toMatchObject({ queued: [], muted: 'quiet_hours' });
    expect(jobs.jobs).toEqual([]);
    expect(await prisma.notification.count({ where: { userId: id, channel: 'IN_APP' } })).toBe(1);
  });

  it('a blocked bot unlinks Telegram; expired push subscriptions are removed', async () => {
    const { jobs, notifier, sender, telegram, push } = setup();
    const chat = `chat-${randomUUID()}`;
    const dead = `https://push.example/${randomUUID()}`;
    const alive = `https://push.example/${randomUUID()}`;
    const id = await user(chat, [dead, alive]);
    await notifier.notify(event(id));
    telegram.next = ['gone'];
    push.next = ['gone', 'sent'];
    const outcomes = [];
    for (const job of jobs.jobs) {
      outcomes.push(await sender.send((job.data as { notificationId: string }).notificationId));
    }
    expect(outcomes.sort()).toEqual(['failed', 'sent']);
    const u = await prisma.user.findUniqueOrThrow({
      where: { id },
      include: { pushSubscriptions: true },
    });
    expect(u.telegramChatId).toBeNull();
    expect(u.pushSubscriptions.map((s) => s.endpoint)).toEqual([alive]);
  });

  it('outages are retried by the queue; permanent provider errors fail the row', async () => {
    const { jobs, notifier, sender, telegram } = setup();
    const id = await user(`chat-${randomUUID()}`);
    await notifier.notify(event(id));
    const notificationId = (jobs.jobs[0]?.data as { notificationId: string }).notificationId;
    telegram.next = [new ExternalServiceError('Telegram', 'HTTP 429', 429)];
    await expect(sender.send(notificationId)).rejects.toBeInstanceOf(ExternalServiceError);
    telegram.next = [new ExternalServiceError('Telegram', 'HTTP 400', 400)];
    await expect(sender.send(notificationId)).resolves.toBe('failed');
    const row = await prisma.notification.findUniqueOrThrow({ where: { id: notificationId } });
    expect(row).toMatchObject({ status: 'FAILED' });
  });
});
