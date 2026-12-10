import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  adminUserListQuerySchema,
  adminUserStatusSchema,
  failedJobsQuerySchema,
  idParamSchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ClientMetaReader } from '../../http/client-meta.js';
import { AuthGuard } from '../auth/index.js';
import { AdminService } from './admin.service.js';

export const queueParamSchema = z.object({ queue: z.string().min(1).max(64) });

@injectable()
export class AdminController extends BaseController {
  constructor(private readonly admin: AdminService) {
    super();
  }

  readonly overview = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.admin.overview());
  });

  readonly users = this.handle(async (_req: Request, res: Response) => {
    this.paginated(
      res,
      await this.admin.users(ValidationPipe.get(res, 'query', adminUserListQuerySchema)),
    );
  });

  readonly user = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.admin.user(id));
  });

  readonly setStatus = this.handle(async (req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    const dto = ValidationPipe.get(res, 'body', adminUserStatusSchema);
    this.ok(
      res,
      await this.admin.setStatus(
        AuthGuard.context(res).userId,
        id,
        dto,
        ClientMetaReader.from(req),
      ),
    );
  });

  readonly failedJobs = this.handle(async (_req: Request, res: Response) => {
    const { queue } = ValidationPipe.get(res, 'params', queueParamSchema);
    const { limit } = ValidationPipe.get(res, 'query', failedJobsQuerySchema);
    this.ok(res, await this.admin.failedJobs(queue, limit));
  });
}
