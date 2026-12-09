import { BaseController, injectable, ValidationPipe } from '@app/core';
import { disableTwoFactorSchema, totpCodeSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from './auth.guard.js';
import { TwoFactorService } from './services/two-factor.service.js';

/** `/auth/2fa/*`: all routes need a signed-in user. */
@injectable()
export class TwoFactorController extends BaseController {
  constructor(private readonly twoFactor: TwoFactorService) {
    super();
  }

  readonly setup = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.twoFactor.setup(AuthGuard.context(res).userId));
  });

  readonly enable = this.handle(async (_req: Request, res: Response) => {
    const { code } = ValidationPipe.get(res, 'body', totpCodeSchema);
    this.ok(res, await this.twoFactor.enable(AuthGuard.context(res).userId, code));
  });

  readonly disable = this.handle(async (_req: Request, res: Response) => {
    const { code, password } = ValidationPipe.get(res, 'body', disableTwoFactorSchema);
    this.ok(res, await this.twoFactor.disable(AuthGuard.context(res).userId, code, password));
  });
}
