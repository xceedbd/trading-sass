import type { InvoiceStatus, SubscriptionStatus } from '../enums/enums.js';
import type { PlanDto } from './plans.js';

/** USDT networks offered at checkout (NOWPayments currency codes). */
export const PAY_CURRENCIES = ['usdttrc20', 'usdterc20', 'usdtbsc'] as const;
export type PayCurrency = (typeof PAY_CURRENCIES)[number];

export const PAY_CURRENCY_LABELS: Record<PayCurrency, string> = {
  usdttrc20: 'USDT on Tron (TRC-20)',
  usdterc20: 'USDT on Ethereum (ERC-20)',
  usdtbsc: 'USDT on BNB Smart Chain (BEP-20)',
};

export interface InvoiceDto {
  id: string;
  planId: string;
  status: InvoiceStatus;
  /** Decimal string, e.g. "49.00". */
  amountUsd: string;
  payCurrency: string | null;
  /** Hosted NOWPayments page; null until the provider invoice exists. */
  paymentUrl: string | null;
  periodDays: number;
  createdAt: string;
  paidAt: string | null;
}

export interface SubscriptionDto {
  id: string;
  status: SubscriptionStatus;
  plan: PlanDto;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  graceUntil: string | null;
  entitlements: { signals: boolean; autoTrading: boolean };
}

export interface MarkPaidResult {
  invoice: InvoiceDto;
  activated: boolean;
}
