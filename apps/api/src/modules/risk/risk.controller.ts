import { BaseController, injectable, ValidationPipe } from '@app/core';
import { killSwitchUpdateSchema, riskSettingsSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { RiskService } from './risk.service.js';

@injectable()
export class RiskController extends BaseController {
  constructor(private readonly service: RiskService) {
    super();
  }

  readonly overview = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.service.overview(AuthGuard.context(res).userId));
  });

  readonly saveSettings = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', riskSettingsSchema);
    this.ok(res, await this.service.saveSettings(AuthGuard.context(res).userId, dto));
  });

  readonly killSwitch = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.service.killSwitchState());
  });

  readonly setKillSwitch = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', killSwitchUpdateSchema);
    this.ok(res, await this.service.setKillSwitch(AuthGuard.context(res).userId, dto));
  });
}
