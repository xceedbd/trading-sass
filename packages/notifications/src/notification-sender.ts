import {
  ExternalServiceError,
  type ChannelName,
  type IClock,
  type INotificationChannel,
  type Logger,
  type NotificationMessage,
} from '@app/core';
import type { NotificationRepository, NotificationToSend } from './notification.repository.js';

export type SendOutcome = 'sent' | 'failed' | 'skipped';

/** A provider answer that a retry can't fix (4xx other than 429). */
const isPermanent = (error: unknown): boolean =>
  error instanceof ExternalServiceError &&
  error.upstreamStatus !== undefined &&
  error.upstreamStatus >= 400 &&
  error.upstreamStatus < 500 &&
  error.upstreamStatus !== 429;

/**
 * Delivers one queued notification row (worker, F-031). Telegram: the user's
 * linked chat; push: every subscribed browser. Gone targets are removed.
 * Rate limits and outages are thrown so BullMQ retries with backoff;
 * finished rows are never sent again.
 */
export class NotificationSender {
  private readonly channels: Map<ChannelName, INotificationChannel>;

  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly repo: NotificationRepository,
    channels: readonly INotificationChannel[],
  ) {
    this.channels = new Map(channels.map((c) => [c.channel, c]));
  }

  async send(notificationId: string, url: string | null = null): Promise<SendOutcome> {
    const row = await this.repo.findToSend(notificationId);
    if (!row || row.status !== 'QUEUED') return 'skipped';
    const message: NotificationMessage = {
      title: row.title,
      body: row.body,
      ...(url === null ? {} : { url }),
    };
    if (row.channel === 'TELEGRAM') return this.telegram(row, message);
    if (row.channel === 'WEB_PUSH') return this.push(row, message);
    return this.fail(row.id, `channel ${row.channel} is not delivered by the worker`);
  }

  private async telegram(
    row: NotificationToSend,
    message: NotificationMessage,
  ): Promise<SendOutcome> {
    const channel = this.channels.get('TELEGRAM');
    const chatId = row.user.telegramChatId;
    if (!channel) return this.fail(row.id, 'Telegram is not configured');
    if (chatId === null) return this.fail(row.id, 'Telegram not linked');
    try {
      const result = await channel.send({ channel: 'TELEGRAM', chatId }, message);
      if (result === 'gone') {
        await this.repo.unlinkTelegram(row.userId, chatId);
        return await this.fail(row.id, 'Telegram chat blocked or deleted; unlinked');
      }
      return await this.succeed(row.id);
    } catch (error) {
      if (isPermanent(error)) return this.fail(row.id, (error as Error).message);
      throw error;
    }
  }

  private async push(row: NotificationToSend, message: NotificationMessage): Promise<SendOutcome> {
    const channel = this.channels.get('WEB_PUSH');
    if (!channel) return this.fail(row.id, 'Web push is not configured');
    let sent = 0;
    let retryable: Error | null = null;
    for (const sub of row.user.pushSubscriptions) {
      try {
        const result = await channel.send(
          {
            channel: 'WEB_PUSH',
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          message,
        );
        if (result === 'gone') await this.repo.removePushSubscription(sub.endpoint);
        else sent++;
      } catch (error) {
        if (!isPermanent(error))
          retryable = error instanceof Error ? error : new Error(String(error));
        this.logger.warn({ notificationId: row.id, err: error }, 'push delivery failed');
      }
    }
    // One browser reached is enough: retrying would repeat the alert on it.
    if (sent > 0) return this.succeed(row.id);
    if (retryable !== null) throw retryable;
    return this.fail(row.id, 'No reachable push subscription');
  }

  private async succeed(id: string): Promise<SendOutcome> {
    await this.repo.finish(id, { sentAt: this.clock.now() });
    return 'sent';
  }

  private async fail(id: string, error: string): Promise<SendOutcome> {
    await this.repo.finish(id, { error });
    return 'failed';
  }
}
