import { planUpdateSchema, planUpsertSchema, TRADING_STYLES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerPlansDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const plan = z
    .object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      priceUsd: z.string().openapi({ example: '49.00' }),
      intervalDays: z.number().int(),
      maxSymbols: z.number().int(),
      maxBrokerAccounts: z.number().int(),
      allowAutoTrading: z.boolean(),
      allowedStyles: z.array(z.enum(TRADING_STYLES)),
      trialDays: z.number().int(),
      sortOrder: z.number().int(),
      isActive: z.boolean(),
    })
    .openapi('Plan');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const admin = {
    security: [{ bearerAuth: [] }],
    responses403: error('Admins only'),
  };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/plans',
    tags: ['plans'],
    summary: 'Active plans for the pricing page',
    responses: { 200: { description: 'Plans', content: ok(z.array(plan)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/plans/{code}',
    tags: ['plans'],
    summary: 'One active plan by code (e.g. STARTER)',
    request: { params: z.object({ code: z.string() }) },
    responses: {
      200: { description: 'Plan', content: ok(plan) },
      404: error('No active plan with this code'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/plans/admin',
    tags: ['plans', 'admin'],
    summary: 'All plans, including inactive (admin)',
    security: admin.security,
    responses: {
      200: { description: 'Plans', content: ok(z.array(plan)) },
      403: admin.responses403,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/plans',
    tags: ['plans', 'admin'],
    summary: 'Create a plan (admin)',
    security: admin.security,
    request: { body: json(planUpsertSchema) },
    responses: {
      201: { description: 'Created', content: ok(plan) },
      403: admin.responses403,
      409: error('Code already used'),
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/plans/{id}',
    tags: ['plans', 'admin'],
    summary: 'Edit price, limits or other fields (admin). The code cannot change.',
    security: admin.security,
    request: { params: idParam, body: json(planUpdateSchema) },
    responses: {
      200: { description: 'Updated', content: ok(plan) },
      403: admin.responses403,
      404: error('No such plan'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/plans/{id}',
    tags: ['plans', 'admin'],
    summary: 'Deactivate a plan (admin). Existing subscriptions keep it.',
    security: admin.security,
    request: { params: idParam },
    responses: { 200: { description: 'Deactivated', content: ok(plan) }, 403: admin.responses403 },
  });
};
