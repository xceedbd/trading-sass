import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerMonitoringDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const status = z.enum(['ok', 'warn', 'fail', 'skipped']);
  const systemStatus = z
    .object({
      status,
      workerHeartbeatAt: z.string().nullable(),
      checkedAt: z.string().nullable(),
      checks: z.array(
        z.object({
          name: z.string().openapi({ example: 'queue-lag:execution' }),
          status,
          message: z.string(),
          value: z.number().nullable(),
        }),
      ),
    })
    .openapi('SystemStatus');
  registry.registerPath({
    method: 'get',
    path: '/monitoring/status',
    tags: ['admin', 'monitoring'],
    security: [{ bearerAuth: [] }],
    summary: 'System health: worker heartbeat, queue backlog, data feed, failed orders (admin)',
    responses: {
      200: {
        description: 'Status',
        content: {
          'application/json': {
            schema: z.object({ success: z.literal(true), data: systemStatus }),
          },
        },
      },
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/monitoring/metrics',
    tags: ['monitoring'],
    summary: 'Prometheus metrics. Bearer METRICS_TOKEN; 404 when the token is not configured.',
    responses: {
      200: {
        description: 'Prometheus text format',
        content: { 'text/plain': { schema: z.string() } },
      },
      401: { description: 'Wrong token', content: { 'application/json': { schema: errorSchema } } },
      404: { description: 'Metrics off', content: { 'application/json': { schema: errorSchema } } },
    },
  });
};
