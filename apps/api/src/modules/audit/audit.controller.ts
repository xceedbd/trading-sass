import { BaseController, injectable, ValidationPipe } from '@app/core';
import { auditLogQuerySchema } from '@app/shared';
import type { Request, Response } from 'express';
import { AuditService } from './audit.service.js';

@injectable()
export class AuditController extends BaseController {
  constructor(private readonly audit: AuditService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.paginated(
      res,
      await this.audit.list(ValidationPipe.get(res, 'query', auditLogQuerySchema)),
    );
  });
}
