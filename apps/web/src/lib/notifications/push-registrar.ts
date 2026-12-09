import { pushSubscriptionSchema, type PushSubscriptionDto } from '@app/shared';

/** Where the service worker is served from (`public/sw.js`). */
export const SERVICE_WORKER_URL = '/sw.js';

export type PushSupport = 'supported' | 'unsupported' | 'denied';

export class PushPermissionError extends Error {
  constructor() {
    super('Notifications are blocked for this site. Allow them in your browser settings.');
    this.name = 'PushPermissionError';
  }
}

/** The browser pieces this class touches, injectable for tests. */
export interface PushEnvironment {
  serviceWorker: ServiceWorkerContainer | undefined;
  hasPushManager: boolean;
  notification:
    | { permission: NotificationPermission; requestPermission(): Promise<NotificationPermission> }
    | undefined;
}

const browserEnvironment = (): PushEnvironment => ({
  serviceWorker:
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined,
  hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
  notification: typeof Notification !== 'undefined' ? Notification : undefined,
});

/**
 * Registers the service worker and manages this browser's push subscription.
 * The server only ever sees the subscription JSON (endpoint + keys).
 */
export class PushRegistrar {
  constructor(private readonly env: PushEnvironment = browserEnvironment()) {}

  support(): PushSupport {
    if (!this.env.serviceWorker || !this.env.hasPushManager || !this.env.notification) {
      return 'unsupported';
    }
    return this.env.notification.permission === 'denied' ? 'denied' : 'supported';
  }

  /** The current subscription of this browser, if any. */
  async current(): Promise<PushSubscription | null> {
    if (this.support() === 'unsupported' || !this.env.serviceWorker) return null;
    const registration = await this.env.serviceWorker.getRegistration(SERVICE_WORKER_URL);
    return (await registration?.pushManager.getSubscription()) ?? null;
  }

  /** Asks for permission, subscribes with the VAPID key and returns the JSON to store. */
  async subscribe(vapidPublicKey: string): Promise<PushSubscriptionDto> {
    const { serviceWorker, notification } = this.env;
    if (this.support() === 'unsupported' || !serviceWorker || !notification) {
      throw new Error('This browser does not support push notifications.');
    }
    const permission = await notification.requestPermission();
    if (permission !== 'granted') throw new PushPermissionError();
    await serviceWorker.register(SERVICE_WORKER_URL);
    const registration = await serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: PushRegistrar.decodeKey(vapidPublicKey),
      }));
    return pushSubscriptionSchema.parse(subscription.toJSON());
  }

  /** Drops this browser's subscription; returns its endpoint for the server, or null. */
  async unsubscribe(): Promise<string | null> {
    const subscription = await this.current();
    if (!subscription) return null;
    await subscription.unsubscribe();
    return subscription.endpoint;
  }

  /** VAPID keys are URL-safe base64; `pushManager.subscribe` wants raw bytes. */
  static decodeKey(base64Url: string): Uint8Array<ArrayBuffer> {
    const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const base64 = padded + '='.repeat((4 - (padded.length % 4)) % 4);
    const raw = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }
}
