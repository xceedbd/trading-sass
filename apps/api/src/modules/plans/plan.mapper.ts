import type { Plan } from '@app/database';
import { TRADING_STYLES, type PlanDto } from '@app/shared';
import { z } from 'zod';

const styles = z.array(z.enum(TRADING_STYLES)).catch([]);

export class PlanMapper {
  static toDto(plan: Plan): PlanDto {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      priceUsd: plan.priceUsd.toFixed(2),
      intervalDays: plan.intervalDays,
      maxSymbols: plan.maxSymbols,
      maxBrokerAccounts: plan.maxBrokerAccounts,
      allowAutoTrading: plan.allowAutoTrading,
      allowedStyles: styles.parse(plan.allowedStyles),
      trialDays: plan.trialDays,
      sortOrder: plan.sortOrder,
      isActive: plan.isActive,
    };
  }
}
