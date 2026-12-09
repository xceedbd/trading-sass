import { BaseController, injectable, ValidationPipe } from '@app/core';
import { backtestCreateSchema, backtestListQuerySchema, idParamSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { BacktestsService } from './backtests.service.js';

@injectable()
export class BacktestsController extends BaseController {
  constructor(private readonly backtests: BacktestsService) {
    super();
  }

  readonly create = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', backtestCreateSchema);
    this.accepted(res, await this.backtests.create(dto, AuthGuard.context(res).userId));
  });

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.paginated(
      res,
      await this.backtests.list(ValidationPipe.get(res, 'query', backtestListQuerySchema)),
    );
  });

  readonly get = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.backtests.get(id));
  });

  readonly trades = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.backtests.trades(id));
  });
}
