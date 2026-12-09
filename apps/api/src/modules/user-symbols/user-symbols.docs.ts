import { TRADING_STYLES, userSymbolsUpdateSchema } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerUserSymbolsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const styles = z.array(z.enum(TRADING_STYLES));
  const mySymbols = z
    .object({
      active: z.boolean(),
      plan: z
        .object({
          code: z.string(),
          name: z.string(),
          maxSymbols: z.number().int(),
          allowedStyles: styles,
        })
        .nullable(),
      mustChoose: z.boolean().openapi({
        description: 'More symbols chosen than the plan allows (after a downgrade)',
      }),
      symbols: z.array(
        z.object({
          symbolId: z.string(),
          name: z.string().openapi({ example: 'XAUUSD' }),
          styles,
          activeStyles: styles,
          entitled: z.boolean(),
        }),
      ),
    })
    .openapi('MySymbols');
  const ok = {
    'application/json': { schema: z.object({ success: z.literal(true), data: mySymbols }) },
  };
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const security = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path: '/me/symbols',
    tags: ['symbols'],
    security,
    summary: 'My followed symbols and styles, with what my plan entitles',
    responses: { 200: { description: 'Selection', content: ok }, 401: error('Sign in first') },
  });
  registry.registerPath({
    method: 'put',
    path: '/me/symbols',
    tags: ['symbols'],
    security,
    summary: 'Replace my followed symbols (at most the plan limit; styles in the plan)',
    request: { body: { content: { 'application/json': { schema: userSymbolsUpdateSchema } } } },
    responses: {
      200: { description: 'Saved', content: ok },
      402: error('No active subscription'),
      422: error('Over the plan limit, a style outside the plan, or an unknown symbol'),
    },
  });
};
