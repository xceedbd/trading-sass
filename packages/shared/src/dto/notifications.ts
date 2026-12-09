import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');

const isTimeZone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** A daily window in the user's time zone; `from` > `to` spans midnight. */
export const quietHoursWindowSchema = z.object({
  from: hhmm,
  to: hhmm,
  timezone: z.string().min(1).max(64).refine(isTimeZone, { error: 'Unknown time zone' }),
});
export type QuietHoursWindowDto = z.output<typeof quietHoursWindowSchema>;

/** Per-event switches, channels and quiet hours (FR-31). */
export const notificationPreferencesSchema = z.object({
  telegramEnabled: z.boolean(),
  webPushEnabled: z.boolean(),
  onNewSignal: z.boolean(),
  onTradeOpened: z.boolean(),
  onTradeClosed: z.boolean(),
  onRiskHalt: z.boolean(),
  onBilling: z.boolean(),
  /** Telegram/push stay silent in this window (risk halts still go out). */
  quietHours: quietHoursWindowSchema.nullable(),
});
export type NotificationPreferencesDto = z.output<typeof notificationPreferencesSchema>;

/** A browser's PushSubscription.toJSON(). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith('https://').max(512),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }),
});
export type PushSubscriptionDto = z.output<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.url().max(512) });

export interface NotificationSettingsDto {
  preferences: NotificationPreferencesDto;
  telegram: { available: boolean; linked: boolean };
  /** VAPID public key for `pushManager.subscribe`; null while push is not configured. */
  push: { publicKey: string | null; subscriptions: number };
}

export interface TelegramLinkDto {
  /** Opens the bot with a one-time start token. */
  url: string;
  expiresAt: string;
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  signalId: string | null;
  createdAt: string;
  readAt: string | null;
}
