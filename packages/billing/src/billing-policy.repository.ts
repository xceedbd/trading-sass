import type { PrismaClient } from '@app/database';
import { z } from 'zod';
import type { BillingPolicy } from './subscription-lifecycle.js';

export const DEFAULT_BILLING_POLICY: BillingPolicy = {
  renewalReminderDays: 3,
  graceDays: 2,
  defaultPayCurrency: 'usdttrc20',
};

const schema = z.object({
  renewalReminderDays: z.number().int().min(0).max(30),
  graceDays: z.number().int().min(0).max(30),
  defaultPayCurrency: z.string().min(2).max(16),
});

/** Reads the `BILLING` app setting (zod-checked; defaults when missing or invalid). */
export class BillingPolicyRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async read(): Promise<BillingPolicy> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'BILLING' } });
    const parsed = schema.safeParse(row?.value);
    return parsed.success ? parsed.data : DEFAULT_BILLING_POLICY;
  }
}
