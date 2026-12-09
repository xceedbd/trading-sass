/**
 * Enums shared by web and api. They mirror the Prisma enums in
 * packages/database/prisma/schema.prisma (a test keeps them in sync) but
 * have no Prisma dependency, so the browser can import them.
 */
const values = <const T extends readonly [string, ...string[]]>(...v: T): T => v;

export const ROLES = values('CUSTOMER', 'SUPPORT', 'ADMIN');
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = values('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BANNED');
export type UserStatus = (typeof USER_STATUSES)[number];

export const SUBSCRIPTION_STATUSES = values(
  'TRIAL',
  'PENDING_PAYMENT',
  'ACTIVE',
  'GRACE',
  'EXPIRED',
  'CANCELLED',
);
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const INVOICE_STATUSES = values(
  'WAITING',
  'CONFIRMING',
  'PARTIALLY_PAID',
  'PAID',
  'EXPIRED',
  'FAILED',
  'REFUNDED',
);
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PLATFORMS = values('MT4', 'MT5');
export type Platform = (typeof PLATFORMS)[number];

export const BROKER_ACCESS_TYPES = values('READONLY', 'TRADING');
export type BrokerAccessType = (typeof BROKER_ACCESS_TYPES)[number];

export const BROKER_ACCOUNT_STATUSES = values(
  'PENDING',
  'DEPLOYING',
  'CONNECTED',
  'DISCONNECTED',
  'ERROR',
  'REMOVED',
);
export type BrokerAccountStatus = (typeof BROKER_ACCOUNT_STATUSES)[number];

/** Ordered from smallest to largest. */
export const TIMEFRAMES = values(
  'M1',
  'M2',
  'M3',
  'M5',
  'M10',
  'M15',
  'M30',
  'H1',
  'H4',
  'H6',
  'H12',
  'D1',
  'W1',
  'MN1',
);
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TRADING_STYLES = values('SCALP', 'DAY', 'SWING');
export type TradingStyle = (typeof TRADING_STYLES)[number];

export const DIRECTIONS = values('BUY', 'SELL');
export type Direction = (typeof DIRECTIONS)[number];

export const SIGNAL_STATUSES = values(
  'PENDING',
  'TRIGGERED',
  'TP1_HIT',
  'TP_HIT',
  'SL_HIT',
  'BREAKEVEN',
  'EXPIRED',
  'INVALIDATED',
  'CANCELLED',
);
export type SignalStatus = (typeof SIGNAL_STATUSES)[number];

export const TRADE_SOURCES = values('AUTO', 'MANUAL');
export type TradeSource = (typeof TRADE_SOURCES)[number];

export const ORDER_TYPES = values('MARKET', 'LIMIT', 'STOP');
export type OrderType = (typeof ORDER_TYPES)[number];

export const TRADE_STATUSES = values(
  'QUEUED',
  'PENDING',
  'OPEN',
  'PARTIALLY_CLOSED',
  'CLOSED',
  'CANCELLED',
  'REJECTED',
  'FAILED',
);
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const NOTIFICATION_CHANNELS = values('TELEGRAM', 'WEB_PUSH', 'EMAIL', 'IN_APP');
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const ZONE_KINDS = values('SUPPLY', 'DEMAND', 'FVG_BULL', 'FVG_BEAR', 'BREAKER', 'FLIP');
export type ZoneKind = (typeof ZONE_KINDS)[number];

export const CONSENT_TYPES = values(
  'TERMS_OF_SERVICE',
  'RISK_DISCLOSURE',
  'PRIVACY_POLICY',
  'AUTO_TRADING',
);
export type ConsentType = (typeof CONSENT_TYPES)[number];
