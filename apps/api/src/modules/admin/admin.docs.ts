import { adminUserStatusSchema, SUBSCRIPTION_STATUSES, USER_STATUSES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerAdminDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const queueCounts = z.object({
    queue: z.string(),
    waiting: z.number().int(),
    active: z.number().int(),
    delayed: z.number().int(),
    failed: z.number().int(),
    oldestWaitingMs: z.number().int().nullable(),
  });
  const overview = z
    .object({
      generatedAt: z.string(),
      users: z.object({
        total: z.number().int(),
        active: z.number().int(),
        pendingVerification: z.number().int(),
        suspended: z.number().int(),
        newLast7Days: z.number().int(),
      }),
      subscriptions: z.object({
        byStatus: z.record(z.string(), z.number().int()),
        byPlan: z.array(
          z.object({
            planId: z.string(),
            code: z.string(),
            name: z.string(),
            priceUsd: z.string().openapi({ example: '49.00' }),
            active: z.number().int(),
          }),
        ),
      }),
      mrrUsd: z.string().openapi({ example: '1490.00', description: 'ACTIVE subscriptions only' }),
      signals: z.object({ last24h: z.number(), last7d: z.number(), open: z.number() }),
      trades: z.object({
        open: z.number(),
        openedToday: z.number(),
        closedToday: z.number(),
        failedToday: z.number(),
      }),
      queues: z.array(queueCounts),
    })
    .openapi('AdminOverview');
  const user = z
    .object({
      id: z.string(),
      email: z.string(),
      name: z.string().nullable(),
      role: z.enum(['CUSTOMER', 'SUPPORT', 'ADMIN']),
      status: z.enum(USER_STATUSES),
      emailVerified: z.boolean(),
      twoFactorEnabled: z.boolean(),
      country: z.string().nullable(),
      createdAt: z.string(),
      lastLoginAt: z.string().nullable(),
      subscription: z
        .object({
          status: z.enum(SUBSCRIPTION_STATUSES),
          planCode: z.string(),
          planName: z.string(),
          currentPeriodEnd: z.string().nullable(),
        })
        .nullable(),
      brokerAccounts: z.number().int(),
      autoTradingAccounts: z.number().int(),
      openTrades: z.number().int(),
    })
    .openapi('AdminUser');
  const failedJob = z
    .object({
      id: z.string(),
      name: z.string(),
      reason: z.string(),
      attempts: z.number().int(),
      failedAt: z.string().nullable(),
    })
    .openapi('FailedJob');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const base = { tags: ['admin'], security: [{ bearerAuth: [] }] };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/admin/overview',
    ...base,
    summary: 'Dashboard numbers: users, subscriptions, MRR, signals, trades, queues (admin)',
    responses: { 200: { description: 'Overview', content: ok(overview) }, 403: error('Not admin') },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/users',
    ...base,
    summary: 'Search users by email or name, newest first (admin)',
    request: {
      query: z.object({
        page: z.number().int().optional(),
        pageSize: z.number().int().optional(),
        q: z.string().optional(),
        status: z.enum(USER_STATUSES).optional(),
      }),
    },
    responses: { 200: { description: 'Users', content: ok(z.array(user)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/users/{id}',
    ...base,
    summary: 'One user (admin)',
    request: { params: idParam },
    responses: { 200: { description: 'User', content: ok(user) }, 404: error('No such user') },
  });
  registry.registerPath({
    method: 'put',
    path: '/admin/users/{id}/status',
    ...base,
    summary:
      'Suspend (signs out everywhere, turns auto trading off) or reactivate a user. Audited (admin).',
    request: {
      params: idParam,
      body: { content: { 'application/json': { schema: adminUserStatusSchema } } },
    },
    responses: {
      200: { description: 'Updated user', content: ok(user) },
      403: error('Yourself or another admin'),
      404: error('No such user'),
      409: error('User is banned'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/queues/{queue}/failed',
    ...base,
    summary: 'Newest failed jobs of a worker queue, without job data (admin)',
    request: {
      params: z.object({ queue: z.string() }),
      query: z.object({ limit: z.number().int().optional() }),
    },
    responses: {
      200: { description: 'Failed jobs', content: ok(z.array(failedJob)) },
      400: error('Unknown queue'),
    },
  });
};
