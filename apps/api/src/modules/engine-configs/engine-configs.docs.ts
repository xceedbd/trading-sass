import { engineConfigCreateSchema, TRADING_STYLES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerEngineConfigsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const params = z.record(z.string(), z.unknown()).openapi({
    description: 'structure, zone, liquidity, range, signal (DETECTION_RULES)',
  });
  const config = z
    .object({
      id: z.string(),
      style: z.enum(TRADING_STYLES),
      version: z.number().int(),
      isActive: z.boolean(),
      notes: z.string().nullable(),
      createdBy: z.string().nullable(),
      createdAt: z.string(),
      params,
      signals: z.number().int(),
      backtestRuns: z.number().int(),
    })
    .openapi('EngineConfig');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const base = { tags: ['engine', 'admin'], security: [{ bearerAuth: [] }] };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/admin/engine-configs',
    ...base,
    summary: 'Engine config versions, newest first per style (admin)',
    request: { query: z.object({ style: z.enum(TRADING_STYLES).optional() }) },
    responses: { 200: { description: 'Versions', content: ok(z.array(config)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/engine-configs/defaults/{style}',
    ...base,
    summary: 'Built-in default parameters of a style (admin)',
    request: { params: z.object({ style: z.enum(TRADING_STYLES) }) },
    responses: { 200: { description: 'Parameters', content: ok(params) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/engine-configs/{id}',
    ...base,
    summary: 'One engine config version (admin)',
    request: { params: idParam },
    responses: {
      200: { description: 'Version', content: ok(config) },
      404: error('No such version'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/engine-configs',
    ...base,
    summary:
      'Save a new (inactive) version. Checked by the engine; stored with defaults filled in. Audited (admin).',
    request: { body: { content: { 'application/json': { schema: engineConfigCreateSchema } } } },
    responses: {
      201: { description: 'Saved', content: ok(config) },
      400: error('Invalid parameters, or below the owner floors (3 confluences, RR 1:3)'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/admin/engine-configs/{id}/activate',
    ...base,
    summary: 'Make this version the live config of its style (next analysis run). Audited (admin).',
    request: { params: idParam },
    responses: {
      200: { description: 'Active', content: ok(config) },
      404: error('No such version'),
    },
  });
};
