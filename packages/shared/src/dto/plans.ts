import { z } from 'zod';
import { TRADING_STYLES } from '../enums/index.js';
import { decimalString } from './common.js';

/** Admin: create or edit a subscription plan (prices editable, interview answer 6). */
export const planUpsertSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,32}$/),
  name: z.string().trim().min(2).max(64),
  description: z.string().trim().max(2_000).optional(),
  priceUsd: decimalString({ maxDecimals: 2, positive: true }),
  intervalDays: z.number().int().min(1).max(366).default(30),
  maxSymbols: z.number().int().min(1).max(100),
  maxBrokerAccounts: z.number().int().min(1).max(20),
  allowAutoTrading: z.boolean().default(true),
  allowedStyles: z.array(z.enum(TRADING_STYLES)).min(1).max(3),
  trialDays: z.number().int().min(0).max(60).default(0),
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});
export type PlanUpsertDto = z.output<typeof planUpsertSchema>;

export const checkoutSchema = z.object({
  planCode: z.string().trim().toUpperCase().min(2).max(32),
  payCurrency: z.enum(['usdttrc20', 'usdterc20', 'usdtbsc']).default('usdttrc20'),
});
export type CheckoutDto = z.output<typeof checkoutSchema>;
