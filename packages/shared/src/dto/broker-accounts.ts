import type { BrokerAccessType, BrokerAccountStatus, Platform } from '../enums/index.js';

/** A connected MT account as the customer sees it. No password is ever returned (or kept). */
export interface BrokerAccountDto {
  id: string;
  label: string | null;
  platform: Platform;
  server: string;
  login: string;
  brokerName: string | null;
  /** READONLY with an investor password, TRADING with the master password (FR-12). */
  accessType: BrokerAccessType;
  isDemo: boolean;
  status: BrokerAccountStatus;
  currency: string | null;
  leverage: number | null;
  /** Decimal strings. */
  balance: string | null;
  equity: string | null;
  autoTradeEnabled: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
}
