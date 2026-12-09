import { NOWPAYMENTS_WEBHOOK_PATH } from '@app/billing';
import { ValidationPipe } from '@app/core';
import { checkoutSchema } from '@app/shared';
import { Router } from 'express';
import { AuthGuard } from '../auth/index.js';
import { invoiceIdParams, type BillingController } from './billing.controller.js';

export const buildBillingRoutes = (controller: BillingController, guard: AuthGuard): Router => {
  const router = Router();
  router.post(
    '/checkout',
    guard.authenticate,
    ValidationPipe.middleware({ body: checkoutSchema }),
    controller.checkout,
  );
  router.get('/invoices', guard.authenticate, controller.invoices);
  router.get(
    '/invoices/:id',
    guard.authenticate,
    ValidationPipe.middleware({ params: invoiceIdParams }),
    controller.invoice,
  );
  router.get('/subscription', guard.authenticate, controller.subscription);
  // Mounted under /billing, so strip that prefix from the shared path constant.
  router.post(NOWPAYMENTS_WEBHOOK_PATH.replace(/^\/billing/, ''), controller.nowPaymentsWebhook);
  router.post(
    '/admin/invoices/:id/mark-paid',
    guard.authenticate,
    AuthGuard.requireRole('ADMIN'),
    ValidationPipe.middleware({ params: invoiceIdParams }),
    controller.markPaid,
  );
  return router;
};
