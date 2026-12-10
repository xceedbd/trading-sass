import type { ChannelName } from '@app/core';
import { QuietHours } from './quiet-hours.js';

/** Event types (Notification.type). */
export const NOTIFICATION_TYPES = [
  'SIGNAL_NEW',
  'TRADE_OPENED',
  'TRADE_CLOSED',
  'RISK_HALT',
  'BILLING',
  /** Admins only: monitoring alerts (F-043). Can't be turned off; ignores quiet hours. */
  'SYSTEM_ALERT',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Stored preferences (`notification_preferences`), defaults when the row is missing. */
export interface Preferences {
  telegramEnabled: boolean;
  webPushEnabled: boolean;
  onNewSignal: boolean;
  onTradeOpened: boolean;
  onTradeClosed: boolean;
  onRiskHalt: boolean;
  onBilling: boolean;
  quietHours: unknown;
}

export const DEFAULT_PREFERENCES: Preferences = {
  telegramEnabled: true,
  webPushEnabled: true,
  onNewSignal: true,
  onTradeOpened: true,
  onTradeClosed: true,
  onRiskHalt: true,
  onBilling: true,
  quietHours: null,
};

const EVENT_PREF: Partial<Record<NotificationType, keyof Preferences>> = {
  SIGNAL_NEW: 'onNewSignal',
  TRADE_OPENED: 'onTradeOpened',
  TRADE_CLOSED: 'onTradeClosed',
  RISK_HALT: 'onRiskHalt',
  BILLING: 'onBilling',
};

/** Alerts that still go out during quiet hours (auto trading stopped). */
const URGENT: ReadonlySet<NotificationType> = new Set(['RISK_HALT', 'SYSTEM_ALERT']);

export interface Reachability {
  hasTelegram: boolean;
  hasPush: boolean;
}

export interface ChannelDecision {
  channels: ChannelName[];
  /** Why nothing goes out on Telegram/push, for the in-app record. */
  muted: 'event_off' | 'quiet_hours' | null;
}

/** Which channels an event goes to for one user (FR-31). Every event is also kept in-app. */
export class NotificationPolicy {
  static decide(
    type: NotificationType,
    prefs: Preferences,
    reach: Reachability,
    now: Date,
  ): ChannelDecision {
    const pref = EVENT_PREF[type];
    if (pref !== undefined && prefs[pref] !== true) return { channels: [], muted: 'event_off' };
    if (!URGENT.has(type) && QuietHours.isQuiet(now, QuietHours.parse(prefs.quietHours))) {
      return { channels: [], muted: 'quiet_hours' };
    }
    const channels: ChannelName[] = [];
    if (prefs.telegramEnabled && reach.hasTelegram) channels.push('TELEGRAM');
    if (prefs.webPushEnabled && reach.hasPush) channels.push('WEB_PUSH');
    return { channels, muted: null };
  }
}
