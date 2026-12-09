import {
  autoTradingUpdateSchema,
  BROKER_ACCESS_TYPES,
  BROKER_ACCOUNT_STATUSES,
  connectBrokerAccountSchema,
  PLATFORMS,
} from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerBrokerAccountsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const account = z
    .object({
      id: z.string(),
      label: z.string().nullable(),
      platform: z.enum(PLATFORMS),
      server: z.string().openapi({ example: 'Exness-MT5Trial8' }),
      login: z.string().openapi({ example: '12345678' }),
      brokerName: z.string().nullable(),
      accessType: z.enum(BROKER_ACCESS_TYPES),
      isDemo: z.boolean(),
      status: z.enum(BROKER_ACCOUNT_STATUSES),
      currency: z.string().nullable(),
      leverage: z.number().int().nullable(),
      balance: z.string().nullable().openapi({ example: '1000.00' }),
      equity: z.string().nullable(),
      autoTradeEnabled: z.boolean(),
      lastError: z.string().nullable(),
      lastSyncedAt: z.string().nullable(),
      createdAt: z.string(),
    })
    .openapi('BrokerAccount');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const base = { tags: ['broker-accounts'], security: [{ bearerAuth: [] }] };
  const idParam = z.object({ id: z.string() });

  registry.registerPath({
    method: 'get',
    path: '/broker-accounts',
    ...base,
    summary: 'My connected MT4/MT5 accounts',
    responses: { 200: { description: 'Accounts', content: ok(z.array(account)) } },
  });
  registry.registerPath({
    method: 'post',
    path: '/broker-accounts',
    ...base,
    summary:
      'Connect an account. The password is sent once to MetaApi and never stored. Investor password = read-only.',
    request: { body: { content: { 'application/json': { schema: connectBrokerAccountSchema } } } },
    responses: {
      201: {
        description: 'Provisioned; terminal is starting (status DEPLOYING)',
        content: ok(account),
      },
      202: {
        description: 'Broker settings still being detected: submit the same details again',
        content: ok(account),
      },
      400: error('Wrong login/password or unknown server'),
      402: error('No active plan'),
      409: error('Already connected'),
      422: error('Plan limit reached'),
      503: error('Broker connections not configured'),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/broker-accounts/{id}/refresh',
    ...base,
    summary: 'Sync status, balance, equity and access type from the terminal',
    request: { params: idParam },
    responses: { 200: { description: 'Account', content: ok(account) }, 404: error('Not found') },
  });
  registry.registerPath({
    method: 'delete',
    path: '/broker-accounts/{id}',
    ...base,
    summary: 'Disconnect and remove the account (trade history is kept)',
    request: { params: idParam },
    responses: { 204: { description: 'Removed' }, 404: error('Not found') },
  });
  registry.registerPath({
    method: 'put',
    path: '/broker-accounts/{id}/auto-trading',
    ...base,
    summary: 'Turn auto trading on (2FA code + risk terms) or off for one account',
    request: {
      params: idParam,
      body: { content: { 'application/json': { schema: autoTradingUpdateSchema } } },
    },
    responses: {
      200: { description: 'Account', content: ok(account) },
      400: error('Invalid two-factor code or terms not accepted'),
      402: error('Plan without auto trading, or not active'),
      403: error('Two-factor authentication off, or real-money account during development'),
      409: error('Read-only or not connected'),
    },
  });
};
