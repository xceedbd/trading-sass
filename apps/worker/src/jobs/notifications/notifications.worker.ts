import { BaseWorker, QUEUE_NAMES, type Logger, type WorkerJob } from '@app/core';
import type { SendOutcome } from '@app/notifications';
import { idSchema } from '@app/shared';
import { z } from 'zod';

const sendSchema = z.object({ notificationId: idSchema, url: z.url().nullable().default(null) });
type SendJob = z.output<typeof sendSchema>;

export interface INotificationDelivery {
  send(notificationId: string, url: string | null): Promise<SendOutcome>;
}

/**
 * Notifications queue (F-031): one `send` job per queued notification row
 * (`notify:<id>`). The limiter keeps the whole queue under Telegram's
 * ~30 messages/second; a 429 is retried by BullMQ with backoff.
 */
export class NotificationsWorker extends BaseWorker<SendJob, SendOutcome> {
  readonly queueName = QUEUE_NAMES.NOTIFICATIONS;
  protected override readonly schema = sendSchema;
  protected override readonly concurrency = 5;
  protected override readonly limiter = { max: 25, duration: 1_000 };

  constructor(
    logger: Logger,
    private readonly delivery: INotificationDelivery,
  ) {
    super(logger);
  }

  protected process(job: WorkerJob<SendJob>): Promise<SendOutcome> {
    return this.delivery.send(job.data.notificationId, job.data.url);
  }
}
