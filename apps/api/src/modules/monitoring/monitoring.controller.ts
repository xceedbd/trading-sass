import { BaseController, injectable } from '@app/core';
import type { Request, Response } from 'express';
import { MonitoringService } from './monitoring.service.js';

@injectable()
export class MonitoringController extends BaseController {
  constructor(private readonly monitoring: MonitoringService) {
    super();
  }

  readonly status = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.monitoring.status());
  });

  readonly metrics = this.handle(async (req: Request, res: Response) => {
    const body = await this.monitoring.metrics(req.get('authorization'));
    res.type('text/plain; version=0.0.4').send(body);
  });
}
