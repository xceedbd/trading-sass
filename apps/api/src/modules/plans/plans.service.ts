import {
  BaseService,
  ConflictError,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  type Logger,
} from '@app/core';
import { Prisma, type Plan } from '@app/database';
import type { PlanDto, PlanUpdateDto, PlanUpsertDto } from '@app/shared';
import { PlanMapper } from './plan.mapper.js';
import { PlansRepository } from './plans.repository.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * Subscription plans. Prices and limits are edited by admins (owner rule:
 * keep prices configurable). Plans are never deleted, only deactivated, so
 * old subscriptions and invoices keep pointing at them.
 */
@injectable()
export class PlansService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly plans: PlansRepository,
    private readonly audit: AuditService,
  ) {
    super(logger);
  }

  async listActive(): Promise<PlanDto[]> {
    return (await this.plans.list(false)).map((p) => PlanMapper.toDto(p));
  }

  async listAll(): Promise<PlanDto[]> {
    return (await this.plans.list(true)).map((p) => PlanMapper.toDto(p));
  }

  /** Active plan by code (checkout uses this). */
  async getActiveByCode(code: string): Promise<Plan> {
    const plan = await this.plans.findByCode(code.toUpperCase());
    if (plan === null || !plan.isActive) throw new NotFoundError('Plan', code);
    return plan;
  }

  async create(dto: PlanUpsertDto, actorId: string): Promise<PlanDto> {
    if ((await this.plans.findByCode(dto.code)) !== null) {
      throw new ConflictError(`Plan ${dto.code} already exists`);
    }
    const plan = await this.plans.create({
      ...dto,
      description: dto.description ?? null,
      priceUsd: new Prisma.Decimal(dto.priceUsd),
    });
    this.logger.info({ actorId, planId: plan.id, code: plan.code }, 'plan created');
    const dtoOut = PlanMapper.toDto(plan);
    await this.audit.record({
      actorId,
      action: 'PLAN_CREATE',
      entity: 'Plan',
      entityId: plan.id,
      meta: { code: plan.code, priceUsd: dtoOut.priceUsd, maxSymbols: plan.maxSymbols },
    });
    return dtoOut;
  }

  async update(id: string, dto: PlanUpdateDto, actorId: string): Promise<PlanDto> {
    const before = await this.plans.findByIdOrThrow(id);
    const data: Prisma.PlanUpdateInput = {};
    for (const [key, value] of Object.entries(dto)) {
      if (value === undefined) continue;
      Object.assign(data, {
        [key]: key === 'priceUsd' ? new Prisma.Decimal(String(value)) : value,
      });
    }
    const plan = await this.plans.update(id, data);
    this.logger.info(
      { actorId, planId: id, changed: Object.keys(dto), oldPrice: before.priceUsd.toFixed(2) },
      'plan updated',
    );
    await this.audit.record({
      actorId,
      action: 'PLAN_UPDATE',
      entity: 'Plan',
      entityId: id,
      meta: {
        changed: Object.keys(dto).filter((k) => dto[k as keyof PlanUpdateDto] !== undefined),
        oldPriceUsd: before.priceUsd.toFixed(2),
        newPriceUsd: plan.priceUsd.toFixed(2),
      },
    });
    return PlanMapper.toDto(plan);
  }

  /** Hides the plan from new customers; existing subscriptions are untouched. */
  async deactivate(id: string, actorId: string): Promise<PlanDto> {
    await this.plans.findByIdOrThrow(id);
    const plan = await this.plans.update(id, { isActive: false });
    this.logger.info({ actorId, planId: id }, 'plan deactivated');
    await this.audit.record({
      actorId,
      action: 'PLAN_DEACTIVATE',
      entity: 'Plan',
      entityId: id,
      meta: { code: plan.code },
    });
    return PlanMapper.toDto(plan);
  }
}
