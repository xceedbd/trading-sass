import { BaseController, injectable, ValidationPipe } from '@app/core';
import { idSchema, planUpdateSchema, planUpsertSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthGuard } from '../auth/index.js';
import { PlanMapper } from './plan.mapper.js';
import { PlansService } from './plans.service.js';

export const planIdParams = z.object({ id: idSchema });
export const planCodeParams = z.object({ code: z.string().trim().min(2).max(32) });

@injectable()
export class PlansController extends BaseController {
  constructor(private readonly plans: PlansService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.plans.listActive());
  });

  readonly byCode = this.handle(async (_req: Request, res: Response) => {
    const { code } = ValidationPipe.get(res, 'params', planCodeParams);
    this.ok(res, PlanMapper.toDto(await this.plans.getActiveByCode(code)));
  });

  readonly listAll = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.plans.listAll());
  });

  readonly create = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', planUpsertSchema);
    this.created(res, await this.plans.create(dto, AuthGuard.context(res).userId));
  });

  readonly update = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', planIdParams);
    const dto = ValidationPipe.get(res, 'body', planUpdateSchema);
    this.ok(res, await this.plans.update(id, dto, AuthGuard.context(res).userId));
  });

  readonly deactivate = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', planIdParams);
    this.ok(res, await this.plans.deactivate(id, AuthGuard.context(res).userId));
  });
}
