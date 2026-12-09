import * as shared from '@app/shared';
import { describe, expect, it } from 'vitest';
import { $Enums } from '../index.js';

/** @app/shared enums (browser-safe copies) must stay identical to the Prisma schema enums. */
const pairs: [string, readonly string[], Record<string, string>][] = [
  ['Role', shared.ROLES, $Enums.Role],
  ['UserStatus', shared.USER_STATUSES, $Enums.UserStatus],
  ['SubscriptionStatus', shared.SUBSCRIPTION_STATUSES, $Enums.SubscriptionStatus],
  ['InvoiceStatus', shared.INVOICE_STATUSES, $Enums.InvoiceStatus],
  ['Platform', shared.PLATFORMS, $Enums.Platform],
  ['BrokerAccessType', shared.BROKER_ACCESS_TYPES, $Enums.BrokerAccessType],
  ['BrokerAccountStatus', shared.BROKER_ACCOUNT_STATUSES, $Enums.BrokerAccountStatus],
  ['Timeframe', shared.TIMEFRAMES, $Enums.Timeframe],
  ['TradingStyle', shared.TRADING_STYLES, $Enums.TradingStyle],
  ['Direction', shared.DIRECTIONS, $Enums.Direction],
  ['SignalStatus', shared.SIGNAL_STATUSES, $Enums.SignalStatus],
  ['TradeSource', shared.TRADE_SOURCES, $Enums.TradeSource],
  ['OrderType', shared.ORDER_TYPES, $Enums.OrderType],
  ['TradeStatus', shared.TRADE_STATUSES, $Enums.TradeStatus],
  ['NotificationChannel', shared.NOTIFICATION_CHANNELS, $Enums.NotificationChannel],
  ['ZoneKind', shared.ZONE_KINDS, $Enums.ZoneKind],
  ['ConsentType', shared.CONSENT_TYPES, $Enums.ConsentType],
];

describe('shared enums', () => {
  it.each(pairs)('%s matches Prisma', (_name, mine, prisma) => {
    expect([...mine]).toEqual(Object.values(prisma));
  });
});
