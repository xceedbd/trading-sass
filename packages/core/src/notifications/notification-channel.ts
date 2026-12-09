/** Delivery channels behind `INotificationChannel` (DB enum `NotificationChannel`). */
export type ChannelName = 'TELEGRAM' | 'WEB_PUSH';

export interface NotificationMessage {
  title: string;
  body: string;
  /** Link opened from the alert (signal page, billing...). */
  url?: string;
}

/** Where one channel delivers for one user. */
export type ChannelTarget =
  | { channel: 'TELEGRAM'; chatId: string }
  | {
      channel: 'WEB_PUSH';
      endpoint: string;
      keys: { p256dh: string; auth: string };
    };

/**
 * `sent`: delivered to the provider. `gone`: the target no longer exists
 * (bot blocked, push subscription expired) and should be removed. Transient
 * failures (rate limit, outage) are thrown so the queue retries them.
 */
export type DeliveryResult = 'sent' | 'gone';

/** One alert channel (Telegram, Web Push; later email, mobile push). */
export interface INotificationChannel {
  readonly channel: ChannelName;
  send(target: ChannelTarget, message: NotificationMessage): Promise<DeliveryResult>;
}
