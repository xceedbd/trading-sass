import type { IClock, INotificationChannel, Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import {
  NotificationRepository,
  NotificationSender,
  TelegramChannel,
  WebPushChannel,
} from '@app/notifications';
import type { WorkerConfig } from '../../config/worker-env.js';

/** Builds the notification sender with the channels whose keys are configured. */
export class NotificationWiring {
  static channels(config: WorkerConfig, logger: Logger): INotificationChannel[] {
    const channels: INotificationChannel[] = [];
    const botToken = config.get('TELEGRAM_BOT_TOKEN');
    if (botToken !== undefined) channels.push(new TelegramChannel(logger, { botToken }));
    else logger.warn('TELEGRAM_BOT_TOKEN not set: Telegram alerts disabled');
    const publicKey = config.get('VAPID_PUBLIC_KEY');
    const privateKey = config.get('VAPID_PRIVATE_KEY');
    if (publicKey !== undefined && privateKey !== undefined) {
      channels.push(
        new WebPushChannel({ publicKey, privateKey, subject: config.get('VAPID_SUBJECT') }),
      );
    } else {
      logger.warn('VAPID keys not set: browser push disabled');
    }
    return channels;
  }

  static sender(
    config: WorkerConfig,
    logger: Logger,
    clock: IClock,
    prisma: PrismaClient,
  ): NotificationSender {
    return new NotificationSender(
      logger,
      clock,
      new NotificationRepository(prisma),
      NotificationWiring.channels(config, logger),
    );
  }
}
