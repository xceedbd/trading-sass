import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  engineConfigCreateSchema,
  engineConfigListQuerySchema,
  engineStyleParamSchema,
  idParamSchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { ClientMetaReader } from '../../http/client-meta.js';
import { AuthGuard } from '../auth/index.js';
import { EngineConfigsService } from './engine-configs.service.js';

@injectable()
export class EngineConfigsController extends BaseController {
  constructor(private readonly configs: EngineConfigsService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    const { style } = ValidationPipe.get(res, 'query', engineConfigListQuerySchema);
    this.ok(res, await this.configs.list(style));
  });

  readonly defaults = this.handle((_req: Request, res: Response) => {
    const { style } = ValidationPipe.get(res, 'params', engineStyleParamSchema);
    this.ok(res, this.configs.defaults(style));
    return Promise.resolve();
  });

  readonly get = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.configs.get(id));
  });

  readonly create = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', engineConfigCreateSchema);
    this.created(
      res,
      await this.configs.create(dto, AuthGuard.context(res).userId, ClientMetaReader.from(req)),
    );
  });

  readonly activate = this.handle(async (req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(
      res,
      await this.configs.activate(id, AuthGuard.context(res).userId, ClientMetaReader.from(req)),
    );
  });
}
