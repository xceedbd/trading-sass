import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  idSchema,
  symbolCreateSchema,
  symbolMapUpsertSchema,
  symbolUpdateSchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthGuard } from '../auth/index.js';
import { SymbolsService } from './symbols.service.js';

export const symbolIdParams = z.object({ id: idSchema });
export const symbolMapParams = z.object({ id: idSchema, mapId: idSchema });

@injectable()
export class SymbolsController extends BaseController {
  constructor(private readonly symbols: SymbolsService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.symbols.listActive());
  });

  readonly listAll = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.symbols.listAll());
  });

  readonly create = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', symbolCreateSchema);
    this.created(res, await this.symbols.create(dto, AuthGuard.context(res).userId));
  });

  readonly update = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', symbolIdParams);
    const dto = ValidationPipe.get(res, 'body', symbolUpdateSchema);
    this.ok(res, await this.symbols.update(id, dto, AuthGuard.context(res).userId));
  });

  readonly deactivate = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', symbolIdParams);
    this.ok(res, await this.symbols.deactivate(id, AuthGuard.context(res).userId));
  });

  readonly maps = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', symbolIdParams);
    this.ok(res, await this.symbols.mapsOf(id));
  });

  readonly upsertMap = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', symbolIdParams);
    const dto = ValidationPipe.get(res, 'body', symbolMapUpsertSchema);
    this.ok(res, await this.symbols.upsertMap(id, dto, AuthGuard.context(res).userId));
  });

  readonly removeMap = this.handle(async (_req: Request, res: Response) => {
    const { id, mapId } = ValidationPipe.get(res, 'params', symbolMapParams);
    await this.symbols.removeMap(id, mapId, AuthGuard.context(res).userId);
    this.noContent(res);
  });
}
