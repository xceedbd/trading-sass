import { BaseController, injectable, ValidationPipe } from '@app/core';
import { userSymbolsUpdateSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { UserSymbolsService } from './user-symbols.service.js';

@injectable()
export class UserSymbolsController extends BaseController {
  constructor(private readonly service: UserSymbolsService) {
    super();
  }

  readonly mine = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.service.mine(AuthGuard.context(res).userId));
  });

  readonly replace = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', userSymbolsUpdateSchema);
    this.ok(res, await this.service.replace(AuthGuard.context(res).userId, dto));
  });
}
