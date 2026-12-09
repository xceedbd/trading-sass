import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  idParamSchema,
  manualTradeSchema,
  tradeListQuerySchema,
  tradePreviewQuerySchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { TradeTicketService } from './trade-ticket.service.js';
import { TradesService } from './trades.service.js';

@injectable()
export class TradesController extends BaseController {
  constructor(
    private readonly service: TradesService,
    private readonly ticket: TradeTicketService,
  ) {
    super();
  }

  readonly preview = this.handle(async (_req: Request, res: Response) => {
    const query = ValidationPipe.get(res, 'query', tradePreviewQuerySchema);
    this.ok(res, await this.ticket.preview(AuthGuard.context(res), query));
  });

  readonly place = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', manualTradeSchema);
    const { trade, created } = await this.service.place(AuthGuard.context(res), dto);
    if (created) this.created(res, trade);
    else this.ok(res, trade);
  });

  readonly list = this.handle(async (_req: Request, res: Response) => {
    const query = ValidationPipe.get(res, 'query', tradeListQuerySchema);
    this.paginated(res, await this.service.list(AuthGuard.context(res).userId, query));
  });

  readonly get = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.service.get(AuthGuard.context(res).userId, id));
  });
}
