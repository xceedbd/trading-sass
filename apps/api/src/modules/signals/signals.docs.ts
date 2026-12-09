import { SIGNAL_STATUSES, TRADING_STYLES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerSignalsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const price = z.string().openapi({ example: '2650.500' });
  const alert = z
    .object({
      id: z.string(),
      symbol: z.string(),
      digits: z.number().int(),
      style: z.enum(TRADING_STYLES),
      direction: z.enum(['BUY', 'SELL']),
      status: z.enum(SIGNAL_STATUSES),
      entryLow: price,
      entryHigh: price,
      entry: price,
      stopLoss: price,
      takeProfit1: price,
      takeProfitFinal: price,
      riskReward: z.string().openapi({ example: '3.10' }),
      confluenceCount: z.number().int(),
      expiresAt: z.string(),
      createdAt: z.string(),
    })
    .openapi('SignalAlert');
  const detail = alert
    .extend({
      score: z.number().int(),
      confluences: z.array(
        z.object({ code: z.string(), label: z.string(), timeframe: z.string() }),
      ),
      timeframes: z.object({
        bias: z.array(z.string()),
        structure: z.array(z.string()),
        entry: z.array(z.string()),
      }),
      chartTimeframe: z.string(),
      explanation: z.string().nullable(),
      triggeredAt: z.string().nullable(),
      closedAt: z.string().nullable(),
      resultR: z.string().nullable(),
      overlays: z.object({
        poi: z
          .object({ kind: z.string(), timeframe: z.string(), top: price, bottom: price })
          .nullable(),
        target: z.object({ source: z.string(), timeframe: z.string(), price }).nullable(),
      }),
    })
    .openapi('SignalDetail');
  const candle = z
    .object({ time: z.number().int(), open: price, high: price, low: price, close: price })
    .openapi('SignalCandle');
  const stats = z
    .object({
      total: z.number().int(),
      open: z.number().int(),
      closed: z.number().int(),
      wins: z.number().int(),
      losses: z.number().int(),
      breakeven: z.number().int(),
      winRate: z.string().nullable().openapi({ example: '62.5' }),
      totalR: z.string(),
      averageR: z.string().nullable(),
    })
    .openapi('SignalStats');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const base = { tags: ['signals'], security: [{ bearerAuth: [] }] };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/signals',
    ...base,
    summary: 'Signals on the caller’s entitled pairs and styles, newest first (admins: all)',
    request: {
      query: z.object({
        page: z.number().int().optional(),
        pageSize: z.number().int().optional(),
        symbolId: z.string().optional(),
        style: z.enum(TRADING_STYLES).optional(),
        status: z.enum(SIGNAL_STATUSES).optional(),
      }),
    },
    responses: { 200: { description: 'Signals', content: ok(z.array(alert)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/signals/stats',
    ...base,
    summary: 'Results of the visible signals (win rate counts TP vs SL)',
    responses: { 200: { description: 'Stats', content: ok(stats) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/signals/{id}',
    ...base,
    summary: 'Signal page data: levels, confluences, AI explanation, chart overlays',
    request: { params: idParam },
    responses: {
      200: { description: 'Signal', content: ok(detail) },
      404: error('No such signal, or not on your plan'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/signals/{id}/candles',
    ...base,
    summary: 'Candles of the signal’s entry timeframe around it (150 bars before, 30 after close)',
    request: { params: idParam },
    responses: {
      200: { description: 'Candles', content: ok(z.array(candle)) },
      404: error('No such signal, or not on your plan'),
    },
  });
};
