import { PAY_CURRENCIES } from './billing.js';
import { z } from 'zod';
import { TRADING_STYLES } from '../enums/index.js';
import { decimalString } from './common.js';

/** Editable plan fields, without defaults (shared by create and update). */
const planFields = {
  name: z.string().trim().min(2).max(64),
  description: z.string().trim().max(2_000).nullable(),
  priceUsd: decimalString({ maxDecimals: 2, positive: true }),
  intervalDays: z.number().int().min(1).max(366),
  maxSymbols: z.number().int().min(1).max(100),
  maxBrokerAccounts: z.number().int().min(1).max(20),
  allowAutoTrading: z.boolean(),
  allowedStyles: z.array(z.enum(TRADING_STYLES)).min(1).max(3),
  trialDays: z.number().int().min(0).max(60),
  sortOrder: z.number().int().min(0),
  isActive: z.boolean(),
};

/** Admin: create a subscription plan (prices editable, interview answer 6). */
export const planUpsertSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,32}$/),
  ...planFields,
  description: planFields.description.optional(),
  intervalDays: planFields.intervalDays.default(30),
  allowAutoTrading: planFields.allowAutoTrading.default(true),
  trialDays: planFields.trialDays.default(0),
  sortOrder: planFields.sortOrder.default(0),
  isActive: planFields.isActive.default(true),
});
export type PlanUpsertDto = z.output<typeof planUpsertSchema>;

/** Admin: change some fields of a plan. The code can't change (invoices refer to it). */
export const planUpdateSchema = z
  .object(planFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type PlanUpdateDto = z.output<typeof planUpdateSchema>;

/** A plan as the API returns it. Money is a decimal string ("49.00"). */
export interface PlanDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceUsd: string;
  intervalDays: number;
  maxSymbols: number;
  maxBrokerAccounts: number;
  allowAutoTrading: boolean;
  allowedStyles: (typeof TRADING_STYLES)[number][];
  trialDays: number;
  sortOrder: number;
  isActive: boolean;
}

export const checkoutSchema = z.object({
  planCode: z.string().trim().toUpperCase().min(2).max(32),
  payCurrency: z.enum(PAY_CURRENCIES).default('usdttrc20'),
});
export type CheckoutDto = z.output<typeof checkoutSchema>;
