import {
  DIRECTIONS,
  LOT_UNAVAILABLE_REASONS,
  manualTradeSchema,
  ORDER_TYPES,
  TRADE_SOURCES,
  TRADE_STATUSES,
  TRADING_STYLES,
} from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerTradesDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const decimal = z.string().openapi({ example: '1.08450' });
  const preview = z
    .object({
      signalId: z.string(),
      brokerAccountId: z.string(),
      symbolId: z.string(),
      symbol: z.string(),
      brokerSymbol: z.string().openapi({ example: 'EURUSDm' }),
      digits: z.number().int(),
      style: z.enum(TRADING_STYLES),
      direction: z.enum(DIRECTIONS),
      orderType: z.enum(ORDER_TYPES),
      entry: decimal,
      stopLoss: decimal,
      takeProfit: decimal,
      takeProfit1: decimal,
      lot: z.string().nullable(),
      lotUnavailable: z.enum(LOT_UNAVAILABLE_REASONS).nullable(),
      riskPercent: z.string(),
      riskAmount: z.string().nullable(),
      balance: z.string(),
      currency: z.string(),
      lotRules: z.object({ minLot: z.string(), maxLot: z.string(), lotStep: z.string() }),
      price: z.object({ bid: decimal, ask: decimal }),
    })
    .openapi('TradePreview');
  const trade = z
    .object({
      id: z.string(),
      brokerAccountId: z.string(),
      signalId: z.string().nullable(),
      symbolId: z.string(),
      symbol: z.string(),
      brokerSymbol: z.string(),
      source: z.enum(TRADE_SOURCES),
      direction: z.enum(DIRECTIONS),
      orderType: z.enum(ORDER_TYPES),
      lot: z.string(),
      remainingLot: z.string(),
      requestedEntry: decimal,
      filledPrice: decimal.nullable(),
      stopLoss: decimal,
      takeProfit: decimal,
      status: z.enum(TRADE_STATUSES),
      profit: z.string().nullable(),
      commission: z.string().nullable(),
      swap: z.string().nullable(),
      closePrice: z.string().nullable(),
      breakevenAt: z.string().nullable(),
      errorMessage: z.string().nullable(),
      createdAt: z.string(),
      openedAt: z.string().nullable(),
      closedAt: z.string().nullable(),
    })
    .openapi('Trade');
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
    path: '/trades/preview',
    tags: ['trades'],
    security,
    summary: 'Pre-filled trade ticket for a signal on one of my broker accounts',
    request: { query: z.object({ signalId: z.string(), brokerAccountId: z.string() }) },
    responses: {
      200: { description: 'Ticket', content: ok(preview) },
      403: error('Real-money accounts are not enabled yet'),
      404: error('Signal or account not found'),
      409: error('Account read-only or not connected'),
      503: error('Broker connections not configured'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/trades',
    tags: ['trades'],
    security,
    summary: 'Send a manual order (idempotent by idempotencyKey)',
    request: { body: { content: { 'application/json': { schema: manualTradeSchema } } } },
    responses: {
      201: { description: 'Order sent', content: ok(trade) },
      200: { description: 'Same idempotencyKey: the stored trade', content: ok(trade) },
      400: error('Invalid ticket or lot not allowed by the broker'),
      422: error('The broker rejected the order'),
      502: error('No confirmation from the broker; check the terminal before retrying'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/trades',
    tags: ['trades'],
    security,
    summary: 'My trades, newest first',
    request: { query: z.object({ page: z.number().optional(), pageSize: z.number().optional() }) },
    responses: { 200: { description: 'Page of trades', content: ok(z.array(trade)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/trades/{id}',
    tags: ['trades'],
    security,
    summary: 'One of my trades',
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: { description: 'Trade', content: ok(trade) }, 404: error('Not found') },
  });
};
