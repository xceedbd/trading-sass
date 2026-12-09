import { BaseRepository, inject, injectable } from '@app/core';
import type { Plan, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

@injectable()
export class PlansRepository extends BaseRepository<
  Plan,
  Prisma.PlanWhereInput,
  Prisma.PlanCreateInput,
  Prisma.PlanUpdateInput,
  Prisma.PlanOrderByWithRelationInput
> {
  protected readonly entityName = 'Plan';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.plan);
  }

  /** Plans in display order; only active ones unless `includeInactive`. */
  list(includeInactive: boolean): Promise<Plan[]> {
    return this.prisma.plan.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { priceUsd: 'asc' }],
    });
  }

  findByCode(code: string): Promise<Plan | null> {
    return this.prisma.plan.findUnique({ where: { code } });
  }
}
