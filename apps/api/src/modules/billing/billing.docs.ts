import { checkoutSchema } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerBillingDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const invoice = z
    .object({
      id: z.string(),
      planId: z.string(),
      status: z.string().openapi({ example: 'PENDING' }),
      amountUsd: z.string().openapi({ example: '49.00' }),
      payCurrency: z.string().nullable(),
      paymentUrl: z.string().nullable(),
      periodDays: z.number().int(),
      createdAt: z.string(),
      paidAt: z.string().nullable(),
    })
    .openapi('Invoice');
  const subscription = z
    .object({
      id: z.string(),
      status: z.string().openapi({ example: 'ACTIVE' }),
      plan: z.looseObject({ id: z.string(), code: z.string(), name: z.string() }),
      currentPeriodStart: z.string().nullable(),
      currentPeriodEnd: z.string().nullable(),
      graceUntil: z.string().nullable(),
      entitlements: z.object({ signals: z.boolean(), autoTrading: z.boolean() }),
    })
    .openapi('Subscription');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const auth = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'post',
    path: '/billing/checkout',
    tags: ['billing'],
    summary: 'Start a USDT payment for a plan. Re-uses an open invoice for the same plan.',
    security: auth,
    request: { body: { content: { 'application/json': { schema: checkoutSchema } } } },
    responses: {
      201: { description: 'Invoice with payment link', content: ok(invoice) },
      403: error('Country blocked or legal documents not accepted'),
      404: error('No active plan with this code'),
      409: error('Already subscribed to another plan'),
      503: error('Payments are not configured'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/billing/invoices',
    tags: ['billing'],
    summary: 'The caller’s invoices, newest first',
    security: auth,
    responses: { 200: { description: 'Invoices', content: ok(z.array(invoice)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/billing/invoices/{id}',
    tags: ['billing'],
    summary: 'One of the caller’s invoices (status for the payment page)',
    security: auth,
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: { description: 'Invoice', content: ok(invoice) },
      404: error('No such invoice for this user'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/billing/subscription',
    tags: ['billing'],
    summary: 'The caller’s current subscription (null when none)',
    security: auth,
    responses: { 200: { description: 'Subscription', content: ok(subscription.nullable()) } },
  });
  registry.registerPath({
    method: 'post',
    path: '/billing/webhooks/nowpayments',
    tags: ['billing', 'webhooks'],
    summary: 'NOWPayments IPN callback. Verified with the x-nowpayments-sig HMAC-SHA512 header.',
    request: { headers: z.object({ 'x-nowpayments-sig': z.string() }) },
    responses: {
      200: {
        description: 'Processed (or a duplicate)',
        content: ok(z.object({ result: z.string() })),
      },
      401: error('Bad signature'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/billing/admin/invoices/{id}/mark-paid',
    tags: ['billing', 'admin'],
    summary: 'Mark an invoice paid by hand and activate the plan (admin)',
    security: auth,
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: {
        description: 'Paid invoice',
        content: ok(z.object({ invoice, activated: z.boolean() })),
      },
      403: error('Admins only'),
      404: error('No such invoice'),
    },
  });
};
