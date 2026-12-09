import { BaseController, injectable, ValidationPipe } from '@app/core';
import { acceptConsentSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { ClientMetaReader } from '../../http/client-meta.js';
import { AuthGuard } from '../auth/index.js';
import { ConsentsService } from './consents.service.js';
import { EligibilityService } from './eligibility.service.js';

@injectable()
export class ConsentsController extends BaseController {
  constructor(
    private readonly consents: ConsentsService,
    private readonly eligibility: EligibilityService,
  ) {
    super();
  }

  readonly documents = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.consents.currentVersions());
  });

  readonly mine = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.consents.status(AuthGuard.context(res).userId));
  });

  readonly accept = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', acceptConsentSchema);
    const userId = AuthGuard.context(res).userId;
    this.created(res, await this.consents.accept(userId, dto, ClientMetaReader.from(req)));
  });

  readonly eligible = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.eligibility.check(AuthGuard.context(res).userId));
  });
}
