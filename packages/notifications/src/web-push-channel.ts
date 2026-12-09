import type {
  ChannelTarget,
  DeliveryResult,
  INotificationChannel,
  NotificationMessage,
} from '@app/core';
import { ExternalServiceError } from '@app/core';
import * as webPush from 'web-push';

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** `mailto:` or https URL push services can contact. */
  subject: string;
}

/** Test seam with web-push's `sendNotification` shape. */
export type PushSender = (
  subscription: webPush.PushSubscription,
  payload: string,
  options: webPush.SendOptions,
) => Promise<{ statusCode: number }>;

/**
 * Browser push via VAPID (`web-push`). 404/410 from the push service ⇒ the
 * subscription expired (`gone`); 429/5xx and network errors are thrown for
 * a retry. The payload is JSON `{ title, body, url }` for the service worker.
 */
export class WebPushChannel implements INotificationChannel {
  readonly channel = 'WEB_PUSH' as const;
  private readonly sender: PushSender;

  constructor(
    private readonly vapid: VapidKeys,
    sender?: PushSender,
  ) {
    this.sender =
      sender ?? ((sub, payload, options) => webPush.sendNotification(sub, payload, options));
  }

  async send(target: ChannelTarget, message: NotificationMessage): Promise<DeliveryResult> {
    if (target.channel !== 'WEB_PUSH') throw new Error('WebPushChannel needs a push target');
    try {
      await this.sender(
        { endpoint: target.endpoint, keys: target.keys },
        JSON.stringify({ title: message.title, body: message.body, url: message.url ?? null }),
        { vapidDetails: this.vapid, TTL: 3_600, urgency: 'high', timeout: 10_000 },
      );
      return 'sent';
    } catch (error) {
      const status = WebPushChannel.statusOf(error);
      if (status === 404 || status === 410) return 'gone';
      throw new ExternalServiceError(
        'WebPush',
        `push failed (${String(status ?? 'network')})`,
        status,
        error,
      );
    }
  }

  private static statusOf(error: unknown): number | undefined {
    if (typeof error === 'object' && error !== null && 'statusCode' in error) {
      const code = error.statusCode;
      return typeof code === 'number' ? code : undefined;
    }
    return undefined;
  }

  static generateKeys(): { publicKey: string; privateKey: string } {
    return webPush.generateVAPIDKeys();
  }
}
