import {
  notificationPreferencesSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
} from '@app/shared';
import { z } from 'zod';
import type { ApiDocs } from '../../openapi/openapi-registry.js';

export const registerNotificationsDocs = (docs: ApiDocs): void => {
  const { registry, errorSchema } = docs;
  const settings = z
    .object({
      preferences: notificationPreferencesSchema,
      telegram: z.object({ available: z.boolean(), linked: z.boolean() }),
      push: z.object({ publicKey: z.string().nullable(), subscriptions: z.number().int() }),
    })
    .openapi('NotificationSettings');
  const notification = z
    .object({
      id: z.string(),
      type: z.string().openapi({ example: 'SIGNAL_NEW' }),
      title: z.string(),
      body: z.string(),
      signalId: z.string().nullable(),
      createdAt: z.string(),
      readAt: z.string().nullable(),
    })
    .openapi('Notification');
  const ok = (data: z.ZodType) => ({
    'application/json': { schema: z.object({ success: z.literal(true), data }) },
  });
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const error = (description: string) => ({
    description,
    content: { 'application/json': { schema: errorSchema } },
  });
  const auth = { tags: ['notifications'], security: [{ bearerAuth: [] }] };

  registry.registerPath({
    method: 'get',
    path: '/notifications',
    ...auth,
    summary: 'My latest 50 alerts (in-app record of every alert)',
    responses: { 200: { description: 'Alerts', content: ok(z.array(notification)) } },
  });
  registry.registerPath({
    method: 'get',
    path: '/notifications/settings',
    ...auth,
    summary: 'Alert preferences, Telegram link state and the VAPID public key',
    responses: { 200: { description: 'Settings', content: ok(settings) } },
  });
  registry.registerPath({
    method: 'put',
    path: '/notifications/preferences',
    ...auth,
    summary: 'Save per-event switches, channels and quiet hours',
    request: { body: json(notificationPreferencesSchema) },
    responses: { 200: { description: 'Saved', content: ok(settings) } },
  });
  registry.registerPath({
    method: 'post',
    path: '/notifications/telegram/link',
    ...auth,
    summary: 'One-time t.me deep link that connects Telegram (15 minutes)',
    responses: {
      201: {
        description: 'Link',
        content: ok(z.object({ url: z.string(), expiresAt: z.string() })),
      },
      503: error('Telegram is not configured yet'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/notifications/telegram',
    ...auth,
    summary: 'Disconnect Telegram',
    responses: { 204: { description: 'Disconnected' } },
  });
  registry.registerPath({
    method: 'post',
    path: '/notifications/telegram/webhook',
    tags: ['notifications'],
    summary: 'Telegram bot webhook (X-Telegram-Bot-Api-Secret-Token required)',
    request: { body: json(z.looseObject({})) },
    responses: { 200: { description: 'Processed' }, 401: error('Bad secret') },
  });
  registry.registerPath({
    method: 'post',
    path: '/notifications/push/subscriptions',
    ...auth,
    summary: "Save this browser's push subscription",
    request: { body: json(pushSubscriptionSchema) },
    responses: { 204: { description: 'Saved' }, 503: error('Push is not configured yet') },
  });
  registry.registerPath({
    method: 'delete',
    path: '/notifications/push/subscriptions',
    ...auth,
    summary: "Remove this browser's push subscription",
    request: { body: json(pushUnsubscribeSchema) },
    responses: { 204: { description: 'Removed' } },
  });
};
