import type { NotificationPreferencesDto, NotificationSettingsDto } from '@app/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AlertSettings } from '@/app/settings/alerts/alert-settings-view';
import { alertFormSchema, toAlertForm, toPreferences } from '@/lib/notifications/alert-form';
import {
  PushPermissionError,
  PushRegistrar,
  type PushEnvironment,
} from '@/lib/notifications/push-registrar';

const prefs = (over: Partial<NotificationPreferencesDto> = {}): NotificationPreferencesDto => ({
  telegramEnabled: true,
  webPushEnabled: false,
  onNewSignal: true,
  onTradeOpened: true,
  onTradeClosed: false,
  onRiskHalt: true,
  onBilling: true,
  quietHours: null,
  ...over,
});

describe('alert form mapping', () => {
  it('defaults quiet hours to 22:00-07:00 in the browser time zone and maps off to null', () => {
    const form = toAlertForm(prefs(), 'Asia/Dhaka');
    expect(form).toMatchObject({
      quietEnabled: false,
      quietFrom: '22:00',
      quietTo: '07:00',
      quietTimezone: 'Asia/Dhaka',
    });
    expect(toPreferences(form)).toEqual(prefs());
  });

  it('round-trips stored quiet hours', () => {
    const stored = prefs({ quietHours: { from: '23:30', to: '06:00', timezone: 'UTC' } });
    expect(toPreferences(toAlertForm(stored, 'Asia/Dhaka'))).toEqual(stored);
  });

  it('checks quiet hour fields only when quiet hours are on', () => {
    const off = { ...toAlertForm(prefs(), 'UTC'), quietTimezone: 'Nowhere/Land' };
    expect(alertFormSchema.safeParse(off).success).toBe(true);
    const on = { ...off, quietEnabled: true, quietFrom: '25:00' };
    const result = alertFormSchema.safeParse(on);
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['quietFrom', 'quietTimezone']));
  });
});

const fakeEnv = (permission: NotificationPermission, granted: NotificationPermission) => {
  const subscription = {
    endpoint: 'https://push.example/1',
    toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
  const subscribe = vi.fn(() => Promise.resolve(subscription));
  const registration = {
    pushManager: { getSubscription: () => Promise.resolve(null), subscribe },
  };
  const register = vi.fn(() => Promise.resolve(registration));
  const env = {
    serviceWorker: {
      register,
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    } as unknown as ServiceWorkerContainer,
    hasPushManager: true,
    notification: { permission, requestPermission: () => Promise.resolve(granted) },
  } satisfies PushEnvironment;
  return { env, subscribe, register };
};

describe('PushRegistrar', () => {
  it('reports unsupported and denied browsers', () => {
    const none: PushEnvironment = {
      serviceWorker: undefined,
      hasPushManager: false,
      notification: undefined,
    };
    expect(new PushRegistrar(none).support()).toBe('unsupported');
    expect(new PushRegistrar(fakeEnv('denied', 'denied').env).support()).toBe('denied');
  });

  it('registers the worker and subscribes with the decoded VAPID key', async () => {
    const { env, subscribe, register } = fakeEnv('default', 'granted');
    const dto = await new PushRegistrar(env).subscribe('AQID_-8');
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([1, 2, 3, 255, 239]),
    });
    expect(dto).toEqual({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } });
  });

  it('stops when the user refuses permission', async () => {
    const { env, register } = fakeEnv('default', 'denied');
    await expect(new PushRegistrar(env).subscribe('AQID')).rejects.toBeInstanceOf(
      PushPermissionError,
    );
    expect(register).not.toHaveBeenCalled();
  });
});

describe('AlertSettings', () => {
  const settings = (over: Partial<NotificationSettingsDto> = {}): NotificationSettingsDto => ({
    preferences: prefs(),
    telegram: { available: true, linked: false },
    push: { publicKey: null, subscriptions: 0 },
    ...over,
  });
  const render = (s: NotificationSettingsDto) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <AlertSettings settings={s} timeZone="UTC" />
      </QueryClientProvider>,
    );

  it('offers Connect Telegram and says when push is not configured', () => {
    const html = render(settings());
    expect(html).toContain('Connect Telegram');
    expect(html).toContain('Browser notifications are not available yet.');
  });

  it('shows a linked Telegram account and the browser count', () => {
    const html = render(
      settings({
        telegram: { available: true, linked: true },
        push: { publicKey: 'key', subscriptions: 2 },
      }),
    );
    expect(html).toContain('Disconnect Telegram');
    expect(html).toContain('Alerts go to 2 browsers.');
  });
});
