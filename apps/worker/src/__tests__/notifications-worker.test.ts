import { FixedClock, LoggerFactory, QUEUE_NAMES } from '@app/core';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config/worker-env.js';
import { createWorkers } from '../jobs/index.js';
import { NotificationWiring } from '../jobs/notifications/notification-wiring.js';
import { NotificationsWorker } from '../jobs/notifications/notifications.worker.js';

const logger = LoggerFactory.silent();
const ID = 'cm0abcdefghijklmnopqrstu';

describe('NotificationsWorker', () => {
  it('validates the job and delivers the row', async () => {
    const calls: [string, string | null][] = [];
    const worker = new NotificationsWorker(logger, {
      send: (id, url) => {
        calls.push([id, url]);
        return Promise.resolve('sent');
      },
    });
    expect(worker.queueName).toBe(QUEUE_NAMES.NOTIFICATIONS);
    await expect(
      worker.handle({
        name: 'send',
        data: { notificationId: ID, url: 'https://app.example/s/1' },
        attemptsMade: 0,
      }),
    ).resolves.toBe('sent');
    await expect(
      worker.handle({ name: 'send', data: { notificationId: ID }, attemptsMade: 0 }),
    ).resolves.toBe('sent');
    expect(calls).toEqual([
      [ID, 'https://app.example/s/1'],
      [ID, null],
    ]);
    await expect(
      worker.handle({ name: 'send', data: { notificationId: 'x' }, attemptsMade: 0 }),
    ).rejects.toThrow();
  });

  it('is registered only with a database', () => {
    const base = { logger, clock: new FixedClock('2026-12-09T12:00:00Z'), redis: {} as never };
    const queues = (withDelivery: boolean) =>
      createWorkers({
        ...base,
        ...(withDelivery
          ? { notifications: { send: () => Promise.resolve('sent' as const) } }
          : {}),
      }).map((w) => w.queueName);
    expect(queues(false)).not.toContain(QUEUE_NAMES.NOTIFICATIONS);
    expect(queues(true)).toContain(QUEUE_NAMES.NOTIFICATIONS);
  });

  it('turns on only the channels whose keys are set', () => {
    const env = { REDIS_URL: 'redis://localhost:6379' };
    expect(NotificationWiring.channels(loadWorkerConfig(env), logger)).toEqual([]);
    const channels = NotificationWiring.channels(
      loadWorkerConfig({
        ...env,
        TELEGRAM_BOT_TOKEN: '1:a',
        VAPID_PUBLIC_KEY: 'p',
        VAPID_PRIVATE_KEY: 'k',
      }),
      logger,
    );
    expect(channels.map((c) => c.channel)).toEqual(['TELEGRAM', 'WEB_PUSH']);
  });
});
