import { backtestCreateSchema, BACKTEST_STATUSES, TRADING_STYLES } from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerBacktestsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const run = z
    .object({
      id: z.string(),
      style: z.enum(TRADING_STYLES),
      engineConfigId: z.string(),
      engineConfigVersion: z.number().int(),
      symbolIds: z.array(z.string()),
      from: z.string().openapi({ example: '2026-01-01T00:00:00.000Z' }),
      to: z.string(),
      status: z.enum(BACKTEST_STATUSES),
      options: z.object({
        spreadPoints: z.number().int(),
        commissionPoints: z.number().int(),
        lookbackBars: z.number().int(),
      }),
      metrics: z.record(z.string(), z.unknown()).nullable().openapi({
        description: 'winRate, expectancyR, totalR, profitFactor, maxDrawdownR, … + bySymbol',
      }),
      error: z.string().nullable(),
      createdBy: z.string().nullable(),
      createdAt: z.string(),
      finishedAt: z.string().nullable(),
    })
    .openapi('BacktestRun');
  const trade = z
    .object({
      id: z.string(),
      symbol: z.string(),
      direction: z.enum(['BUY', 'SELL']),
      entryTime: z.string(),
      entry: z.string().openapi({ example: '2391.50' }),
      stopLoss: z.string(),
      takeProfit: z.string(),
      exitTime: z.string().nullable(),
      exitPrice: z.string().nullable(),
      resultR: z.string().nullable().openapi({ example: '3.85' }),
      meta: z
        .record(z.string(), z.unknown())
        .openapi({ description: 'outcome, filled, TP1, confluences…' }),
    })
    .openapi('BacktestTrade');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const base = { tags: ['backtests', 'admin'], security: [{ bearerAuth: [] }] };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'post',
    path: '/admin/backtests',
    ...base,
    summary: 'Queue a backtest run (admin). Uses the style’s active engine config by default.',
    request: { body: { content: { 'application/json': { schema: backtestCreateSchema } } } },
    responses: {
      202: { description: 'Queued', content: ok(run) },
      400: error('Invalid window, symbols or config style'),
      404: error('No such engine config'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/backtests',
    ...base,
    summary: 'Backtest runs, newest first (admin)',
    request: {
      query: z.object({
        page: z.number().int().optional(),
        pageSize: z.number().int().optional(),
        style: z.enum(TRADING_STYLES).optional(),
      }),
    },
    responses: { 200: { description: 'Runs', content: ok(z.array(run)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/backtests/{id}',
    ...base,
    summary: 'One backtest run with its metrics (admin)',
    request: { params: idParam },
    responses: { 200: { description: 'Run', content: ok(run) }, 404: error('No such run') },
  });
  registry.registerPath({
    method: 'get',
    path: '/admin/backtests/{id}/trades',
    ...base,
    summary: 'Simulated trades of a run (admin)',
    request: { params: idParam },
    responses: {
      200: { description: 'Trades', content: ok(z.array(trade)) },
      404: error('No such run'),
    },
  });
};
