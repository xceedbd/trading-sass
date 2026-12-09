import { BaseController, injectable, ValidationPipe } from '@app/core';
import { checkoutSchema, idSchema } from '@app/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { RawBodyRequest } from '../../app.js';
import { AuthGuard } from '../auth/index.js';
import { BillingService } from './billing.service.js';

export const invoiceIdParams = z.object({ id: idSchema });

@injectable()
export class BillingController extends BaseController {
  constructor(private readonly billing: BillingService) {
    super();
  }

  readonly checkout = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', checkoutSchema);
    this.created(res, await this.billing.checkout(AuthGuard.context(res).userId, dto));
  });

  readonly invoices = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.billing.invoicesOf(AuthGuard.context(res).userId));
  });

  readonly invoice = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', invoiceIdParams);
    this.ok(res, await this.billing.invoiceOf(AuthGuard.context(res).userId, id));
  });

  readonly subscription = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.billing.subscriptionOf(AuthGuard.context(res).userId));
  });

  /** Always answers 200 once verified, so the provider stops retrying processed events. */
  readonly nowPaymentsWebhook = this.handle(async (req: Request, res: Response) => {
    const raw = (req as RawBodyRequest).rawBody ?? '';
    const headers = { 'x-nowpayments-sig': req.get('x-nowpayments-sig') };
    this.ok(res, { result: await this.billing.webhook(raw, headers) });
  });

  readonly markPaid = this.handle(async (_req: Request, res: Response) => {
    const { id } = ValidationPipe.get(res, 'params', invoiceIdParams);
    this.ok(res, await this.billing.markPaid(id, AuthGuard.context(res).userId));
  });
}
