import {
  notificationJobId,
  QUEUE_NAMES,
  SEND_NOTIFICATION_JOB,
  type IClock,
  type IJobQueue,
  type Logger,
} from '@app/core';
import { NotificationPolicy, type NotificationType } from './notification-policy.js';
import type { NewNotification, NotificationRepository } from './notification.repository.js';

export interface NotificationEvent {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  url?: string;
  /** Set for signal alerts; makes a repeated event for the same signal a no-op. */
  signalId?: string;
}

export interface NotifyResult {
  /** False when this signal event was already recorded for the user. */
  created: boolean;
  /** Notification ids queued for Telegram / push delivery. */
  queued: string[];
  muted: 'event_off' | 'quiet_hours' | null;
}

/**
 * Entry point for every alert (FR-29..31): stores an in-app record, picks
 * channels from the user's preferences and quiet hours, and queues one
 * delivery job per channel (`notify:<id>`), so the worker sends them at the
 * providers' pace.
 */
export class Notifier {
  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly repo: NotificationRepository,
    private readonly jobs: IJobQueue,
  ) {}

  async notify(event: NotificationEvent): Promise<NotifyResult> {
    if (
      event.signalId !== undefined &&
      (await this.repo.existsFor(event.userId, event.signalId, event.type))
    ) {
      return { created: false, queued: [], muted: null };
    }
    const now = this.clock.now();
    const [prefs, reach] = await Promise.all([
      this.repo.preferences(event.userId),
      this.repo.reach(event.userId),
    ]);
    const decision = NotificationPolicy.decide(
      event.type,
      prefs,
      { hasTelegram: reach.telegramChatId !== null, hasPush: reach.pushCount > 0 },
      now,
    );
    const base = {
      userId: event.userId,
      signalId: event.signalId ?? null,
      type: event.type,
      title: event.title,
      body: event.body,
    };
    const rows: NewNotification[] = [
      { ...base, channel: 'IN_APP', sentAt: now },
      ...decision.channels.map((channel) => ({ ...base, channel, sentAt: null })),
    ];
    const stored = await this.repo.createAll(rows);
    const queued = stored.filter((n) => n.channel !== 'IN_APP');
    for (const n of queued) {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.NOTIFICATIONS,
        name: SEND_NOTIFICATION_JOB,
        data: { notificationId: n.id, url: event.url ?? null },
        jobId: notificationJobId(n.id),
      });
    }
    if (decision.muted !== null) {
      this.logger.debug(
        { userId: event.userId, type: event.type, muted: decision.muted },
        'alert muted',
      );
    }
    return { created: true, queued: queued.map((n) => n.id), muted: decision.muted };
  }
}
