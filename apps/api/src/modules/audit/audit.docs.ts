import { AUDIT_ACTIONS } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerAuditDocs = (docs: ApiDocs): void => {
  const entry = z
    .object({
      id: z.string(),
      action: z.enum(AUDIT_ACTIONS),
      entity: z.string().openapi({ example: 'BrokerAccount' }),
      entityId: z.string().nullable(),
      actor: z.object({ id: z.string(), email: z.string() }).nullable(),
      ip: z.string().nullable(),
      meta: z.unknown().openapi({ description: 'What changed (never secrets)' }),
      createdAt: z.string(),
    })
    .openapi('AuditLogEntry');
  docs.registry.registerPath({
    method: 'get',
    path: '/admin/audit-logs',
    tags: ['admin'],
    security: [{ bearerAuth: [] }],
    summary: 'Audit trail, newest first (admin)',
    request: {
      query: z.object({
        page: z.number().int().optional(),
        pageSize: z.number().int().optional(),
        action: z.enum(AUDIT_ACTIONS).optional(),
        actor: z.string().optional().openapi({ description: 'Actor id or part of their email' }),
        entity: z.string().optional(),
        entityId: z.string().optional(),
        from: z.string().optional().openapi({ example: '2026-12-01T00:00:00Z' }),
        to: z.string().optional(),
      }),
    },
    responses: {
      200: {
        description: 'Entries',
        content: {
          'application/json': {
            schema: z.object({ success: z.literal(true), data: z.array(entry) }),
          },
        },
      },
    },
  });
};
