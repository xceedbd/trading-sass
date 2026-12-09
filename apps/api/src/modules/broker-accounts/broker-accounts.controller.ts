import { BaseController, injectable, ValidationPipe } from '@app/core';
import { autoTradingUpdateSchema, connectBrokerAccountSchema, idParamSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { ClientMetaReader } from '../../http/client-meta.js';
import { AuthGuard } from '../auth/index.js';
import { AutoTradingService } from './auto-trading.service.js';
import { BrokerAccountsService } from './broker-accounts.service.js';

@injectable()
export class BrokerAccountsController extends BaseController {
  constructor(
    private readonly accounts: BrokerAccountsService,
    private readonly autoTrading: AutoTradingService,
  ) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.accounts.list(AuthGuard.context(res).userId));
  });

  /** 201 when provisioned (deploying), 202 while the broker is still being detected. */
  readonly connect = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', connectBrokerAccountSchema);
    const result = await this.accounts.connect(AuthGuard.context(res).userId, dto);
    if (result.pending) this.accepted(res, result.account);
    else this.created(res, result.account);
  });

  readonly refresh = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    this.ok(res, await this.accounts.refresh(AuthGuard.context(res).userId, id));
  });

  readonly setAutoTrading = this.handle(async (req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    const dto = ValidationPipe.get(res, 'body', autoTradingUpdateSchema);
    const userId = AuthGuard.context(res).userId;
    this.ok(res, await this.autoTrading.update(userId, id, dto, ClientMetaReader.from(req)));
  });

  readonly remove = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', idParamSchema);
    await this.accounts.remove(AuthGuard.context(res).userId, id);
    this.noContent(res);
  });
}
