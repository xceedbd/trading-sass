import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, NotificationPolicy } from '../notification-policy.js';
import { QuietHours } from '../quiet-hours.js';

const reach = { hasTelegram: true, hasPush: true };
// 2026-12-09 17:30 UTC = 23:30 in Dhaka (UTC+6).
const NIGHT_DHAKA = new Date('2026-12-09T17:30:00Z');
const NOON_DHAKA = new Date('2026-12-09T06:00:00Z');
const quiet = { from: '22:00', to: '06:00', timezone: 'Asia/Dhaka' };

describe('QuietHours', () => {
  it('checks the window in the user time zone, wrapping midnight', () => {
    expect(QuietHours.isQuiet(NIGHT_DHAKA, quiet)).toBe(true);
    expect(QuietHours.isQuiet(NOON_DHAKA, quiet)).toBe(false);
    expect(QuietHours.isQuiet(new Date('2026-12-09T23:59:00Z'), quiet)).toBe(true); // 05:59
    expect(QuietHours.isQuiet(new Date('2026-12-10T00:00:00Z'), quiet)).toBe(false); // 06:00
    expect(
      QuietHours.isQuiet(NOON_DHAKA, { from: '11:00', to: '13:00', timezone: 'Asia/Dhaka' }),
    ).toBe(true);
    expect(QuietHours.isQuiet(NOON_DHAKA, { from: '09:00', to: '09:00', timezone: 'UTC' })).toBe(
      false,
    );
    expect(QuietHours.isQuiet(NOON_DHAKA, null)).toBe(false);
  });

  it('rejects bad windows', () => {
    expect(QuietHours.parse({ from: '25:00', to: '06:00', timezone: 'UTC' })).toBeNull();
    expect(QuietHours.parse({ from: '22:00', to: '06:00', timezone: 'Mars/Base' })).toBeNull();
    expect(QuietHours.parse(quiet)).toEqual(quiet);
  });
});

describe('NotificationPolicy', () => {
  it('uses every enabled channel the user can be reached on', () => {
    expect(NotificationPolicy.decide('SIGNAL_NEW', DEFAULT_PREFERENCES, reach, NOON_DHAKA)).toEqual(
      {
        channels: ['TELEGRAM', 'WEB_PUSH'],
        muted: null,
      },
    );
    expect(
      NotificationPolicy.decide(
        'SIGNAL_NEW',
        { ...DEFAULT_PREFERENCES, telegramEnabled: false },
        { hasTelegram: true, hasPush: false },
        NOON_DHAKA,
      ).channels,
    ).toEqual([]);
  });

  it('respects per-event switches', () => {
    expect(
      NotificationPolicy.decide(
        'TRADE_CLOSED',
        { ...DEFAULT_PREFERENCES, onTradeClosed: false },
        reach,
        NOON_DHAKA,
      ),
    ).toEqual({ channels: [], muted: 'event_off' });
  });

  it('quiet hours mute everything except a risk halt', () => {
    const prefs = { ...DEFAULT_PREFERENCES, quietHours: quiet };
    expect(NotificationPolicy.decide('SIGNAL_NEW', prefs, reach, NIGHT_DHAKA)).toEqual({
      channels: [],
      muted: 'quiet_hours',
    });
    expect(NotificationPolicy.decide('RISK_HALT', prefs, reach, NIGHT_DHAKA).channels).toEqual([
      'TELEGRAM',
      'WEB_PUSH',
    ]);
  });

  it('system alerts go out even at night and with every event switched off', () => {
    const prefs = {
      ...DEFAULT_PREFERENCES,
      quietHours: quiet,
      onNewSignal: false,
      onTradeOpened: false,
      onTradeClosed: false,
      onRiskHalt: false,
      onBilling: false,
    };
    expect(NotificationPolicy.decide('SYSTEM_ALERT', prefs, reach, NIGHT_DHAKA)).toEqual({
      channels: ['TELEGRAM', 'WEB_PUSH'],
      muted: null,
    });
  });
});
