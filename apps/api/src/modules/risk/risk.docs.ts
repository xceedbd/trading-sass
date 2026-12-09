import { killSwitchUpdateSchema, riskSettingsSchema, TRADING_STYLES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerRiskDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const settings = z
    .object({
      riskPercent: z.string().openapi({ example: '1.00' }),
      dailyLossLimitPct: z.string().openapi({ example: '3.00' }),
      maxOpenTrades: z.number().int(),
      autoTradeStyles: z.array(z.enum(TRADING_STYLES)),
      maxSpreadPoints: z.number().int().nullable(),
    })
    .openapi('RiskSettings');
  const overview = z
    .object({
      settings,
      today: z
        .object({
          tradingDay: z.string().openapi({ example: '2026-12-09' }),
          startingBalance: z.string(),
          realizedPnl: z.string(),
          lossLimit: z.string(),
          halted: z.boolean(),
          haltReason: z.string().nullable(),
          resumesAt: z.string(),
        })
        .nullable()
        .openapi({ description: 'Null until the first auto-trading check of the broker day' }),
      autoTradingPaused: z.boolean().openapi({ description: 'Platform kill switch is on' }),
    })
    .openapi('RiskOverview');
  const killSwitch = z
    .object({
      halted: z.boolean(),
      reason: z.string().nullable(),
      at: z.string().nullable(),
      by: z.string().nullable(),
    })
    .openapi('KillSwitch');
  const ok = (schema: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data: schema }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const security = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path: '/risk',
    tags: ['risk'],
    security,
    summary: "My risk settings and today's daily loss state",
    responses: { 200: { description: 'Overview', content: ok(overview) }, 401: error('Sign in') },
  });
  registry.registerPath({
    method: 'put',
    path: '/risk/settings',
    tags: ['risk'],
    security,
    summary: 'Save my risk per trade, daily loss limit, max open trades and auto-traded styles',
    request: { body: { content: { 'application/json': { schema: riskSettingsSchema } } } },
    responses: {
      200: { description: 'Saved', content: ok(overview) },
      400: error('Out of the allowed range'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/risk/kill-switch',
    tags: ['risk', 'admin'],
    security,
    summary: 'Admin: platform-wide auto-trading kill switch',
    responses: { 200: { description: 'State', content: ok(killSwitch) }, 403: error('Admins') },
  });
  registry.registerPath({
    method: 'put',
    path: '/risk/kill-switch',
    tags: ['risk', 'admin'],
    security,
    summary: 'Admin: stop or resume all auto trading',
    request: { body: { content: { 'application/json': { schema: killSwitchUpdateSchema } } } },
    responses: { 200: { description: 'Changed', content: ok(killSwitch) }, 403: error('Admins') },
  });
};
