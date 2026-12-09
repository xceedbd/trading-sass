import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerHealthDocs = (docs: ApiDocs): void => {
  const report = z
    .object({
      success: z.literal(true),
      data: z.object({
        status: z.enum(['ok', 'degraded']),
        version: z.string(),
        time: z.string(),
        uptimeSeconds: z.number().int(),
        checks: z.record(z.string(), z.enum(['up', 'down'])),
      }),
    })
    .openapi('HealthReport');

  docs.registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['health'],
    summary: 'Readiness: API and its dependencies',
    responses: {
      200: {
        description: 'All dependencies up',
        content: { 'application/json': { schema: report } },
      },
      503: {
        description: 'A dependency is down',
        content: { 'application/json': { schema: report } },
      },
    },
  });
  docs.registry.registerPath({
    method: 'get',
    path: '/health/live',
    tags: ['health'],
    summary: 'Liveness: the process is running',
    responses: { 200: { description: 'Alive' } },
  });
};
