import { BaseController, injectable, ValidationPipe } from '@app/core';
import { idParamSchema, signalListQuerySchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { SignalsService } from './signals.service.js';

@injectable()
export class SignalsController extends BaseController {
  constructor(private readonly signals: SignalsService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    const query = ValidationPipe.get(res, 'query', signalListQuerySchema);
    this.paginated(res, await this.signals.list(AuthGuard.context(res), query));
  });

  readonly stats = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.signals.stats(AuthGuard.context(res)));
  });

  readonly get = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.signals.get(AuthGuard.context(res), id));
  });

  readonly candles = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.signals.candles(AuthGuard.context(res), id));
  });
}
