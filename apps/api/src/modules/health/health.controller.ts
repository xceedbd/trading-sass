import { BaseController, injectable } from '@app/core';
import type { Request, Response } from 'express';
import { HealthService } from './health.service.js';

@injectable()
export class HealthController extends BaseController {
  constructor(private readonly health: HealthService) {
    super();
  }

  /** Readiness: 200 when every dependency is up, 503 otherwise. */
  readonly readiness = this.handle(async (_req: Request, res: Response) => {
    const report = await this.health.report();
    res.status(report.status === 'ok' ? 200 : 503).json({ success: true, data: report });
  });

  /** Liveness: the process is running (no dependency checks). */
  readonly liveness = this.handle(async (_req: Request, res: Response) => {
    await Promise.resolve();
    this.ok(res, { status: 'ok' });
  });
}
