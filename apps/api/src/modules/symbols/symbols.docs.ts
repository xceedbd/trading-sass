import {
  ASSET_CLASSES,
  symbolCreateSchema,
  symbolMapUpsertSchema,
  symbolUpdateSchema,
} from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerSymbolsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const symbolMap = z
    .object({
      id: z.string(),
      symbolId: z.string(),
      brokerServer: z.string().openapi({ example: 'Exness-MT5Real8' }),
      brokerSymbol: z.string().openapi({ example: 'XAUUSDm' }),
      minLot: z.string().openapi({ example: '0.01' }),
      maxLot: z.string(),
      lotStep: z.string(),
      stopsLevelPts: z.number().int(),
    })
    .openapi('SymbolMap');
  const symbol = z
    .object({
      id: z.string(),
      name: z.string().openapi({ example: 'XAUUSD' }),
      description: z.string().nullable(),
      assetClass: z.enum(ASSET_CLASSES),
      digits: z.number().int(),
      pipSize: z.string().openapi({ example: '0.1' }),
      contractSize: z.string().openapi({ example: '100' }),
      feedSymbol: z.string().openapi({ example: 'XAUUSDm' }),
      isActive: z.boolean(),
      sortOrder: z.number().int(),
    })
    .openapi('Symbol');
  const symbolWithMaps = symbol.extend({ maps: z.array(symbolMap) }).openapi('SymbolWithMaps');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const security = [{ bearerAuth: [] }];
  const idParam = z.object({ id: z.string() });
  const admin = { tags: ['symbols', 'admin'], security };

  registry.registerPath({
    method: 'get',
    path: '/symbols',
    tags: ['symbols'],
    summary: 'Active symbols customers can follow',
    responses: { 200: { description: 'Symbols', content: ok(z.array(symbol)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/symbols/admin',
    ...admin,
    summary: 'All symbols with their per-broker names (admin)',
    responses: {
      200: { description: 'Symbols', content: ok(z.array(symbolWithMaps)) },
      403: error('Admins only'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/symbols',
    ...admin,
    summary: 'Add a symbol (admin)',
    request: { body: json(symbolCreateSchema) },
    responses: {
      201: { description: 'Created', content: ok(symbol) },
      409: error('Name already used'),
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/symbols/{id}',
    ...admin,
    summary: 'Edit a symbol (admin). The name cannot change.',
    request: { params: idParam, body: json(symbolUpdateSchema) },
    responses: {
      200: { description: 'Updated', content: ok(symbol) },
      404: error('No such symbol'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/symbols/{id}',
    ...admin,
    summary: 'Deactivate a symbol (admin). History keeps it.',
    request: { params: idParam },
    responses: { 200: { description: 'Deactivated', content: ok(symbol) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/symbols/{id}/maps',
    ...admin,
    summary: 'Per-broker names and lot rules of a symbol (admin)',
    request: { params: idParam },
    responses: { 200: { description: 'Maps', content: ok(z.array(symbolMap)) } },
  });
  registry.registerPath({
    method: 'put',
    path: '/symbols/{id}/maps',
    ...admin,
    summary: 'Set how one broker server names this symbol (admin; one row per server)',
    request: { params: idParam, body: json(symbolMapUpsertSchema) },
    responses: { 200: { description: 'Saved', content: ok(symbolMap) } },
  });
  registry.registerPath({
    method: 'delete',
    path: '/symbols/{id}/maps/{mapId}',
    ...admin,
    summary: 'Remove a broker mapping (admin)',
    request: { params: z.object({ id: z.string(), mapId: z.string() }) },
    responses: { 204: { description: 'Removed' }, 404: error('No such mapping') },
  });
};
