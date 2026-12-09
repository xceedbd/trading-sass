import { ExternalServiceError, LoggerFactory } from '@app/core';
import { describe, expect, it } from 'vitest';
import { parseStartCommand, TelegramChannel } from '../telegram-channel.js';
import { WebPushChannel, type PushSender } from '../web-push-channel.js';

const logger = LoggerFactory.silent();
const message = {
  title: 'BUY XAUUSD <Day>',
  body: 'Entry 2650.5 & SL 2641.2',
  url: 'https://app.example/s/1',
};

const telegramFetch = (status: number, body: unknown) => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: url instanceof Request ? url.url : url.toString(),
      body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
        string,
        unknown
      >,
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { calls, fetchFn };
};

describe('TelegramChannel', () => {
  it('sends escaped HTML to the chat', async () => {
    const { calls, fetchFn } = telegramFetch(200, { ok: true, result: {} });
    const channel = new TelegramChannel(logger, { botToken: '123:abc', fetchFn });
    await expect(channel.send({ channel: 'TELEGRAM', chatId: '42' }, message)).resolves.toBe(
      'sent',
    );
    expect(calls[0]?.url).toBe('https://api.telegram.org/bot123:abc/sendMessage');
    expect(calls[0]?.body).toMatchObject({
      chat_id: '42',
      parse_mode: 'HTML',
      text: '<b>BUY XAUUSD &lt;Day&gt;</b>\nEntry 2650.5 &amp; SL 2641.2\n<a href="https://app.example/s/1">Open</a>',
    });
  });

  it('a blocked bot or missing chat is gone; rate limits are thrown for a retry', async () => {
    const blocked = new TelegramChannel(logger, {
      botToken: 't',
      fetchFn: telegramFetch(403, {
        ok: false,
        description: 'Forbidden: bot was blocked by the user',
      }).fetchFn,
    });
    await expect(blocked.send({ channel: 'TELEGRAM', chatId: '1' }, message)).resolves.toBe('gone');
    const missing = new TelegramChannel(logger, {
      botToken: 't',
      fetchFn: telegramFetch(400, { ok: false, description: 'Bad Request: chat not found' })
        .fetchFn,
    });
    await expect(missing.send({ channel: 'TELEGRAM', chatId: '1' }, message)).resolves.toBe('gone');
    const limited = new TelegramChannel(logger, {
      botToken: 't',
      fetchFn: telegramFetch(429, { ok: false, parameters: { retry_after: 3 } }).fetchFn,
    });
    await expect(limited.send({ channel: 'TELEGRAM', chatId: '1' }, message)).rejects.toMatchObject(
      {
        upstreamStatus: 429,
      },
    );
  });

  it('builds deep links and reads /start <token> from private chats only', () => {
    expect(TelegramChannel.deepLink('SignalsBot', 'abcDEF123_-xyz7890')).toBe(
      'https://t.me/SignalsBot?start=abcDEF123_-xyz7890',
    );
    const update = (text: string, type = 'private') => ({
      update_id: 1,
      message: { message_id: 1, chat: { id: 987654321, type }, text },
    });
    expect(parseStartCommand(update('/start abcDEF123_-xyz7890'))).toEqual({
      chatId: '987654321',
      token: 'abcDEF123_-xyz7890',
    });
    expect(parseStartCommand(update('/start'))).toBeNull();
    expect(parseStartCommand(update('/start abcDEF123_-xyz7890', 'group'))).toBeNull();
    expect(parseStartCommand({ callback_query: {} })).toBeNull();
  });
});

describe('WebPushChannel', () => {
  const vapid = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:ops@example.com' };
  const target = {
    channel: 'WEB_PUSH' as const,
    endpoint: 'https://push.example/abc',
    keys: { p256dh: 'p', auth: 'a' },
  };

  it('sends the JSON payload with VAPID details', async () => {
    const calls: Parameters<PushSender>[] = [];
    const channel = new WebPushChannel(vapid, (...args) => {
      calls.push(args);
      return Promise.resolve({ statusCode: 201 });
    });
    await expect(channel.send(target, message)).resolves.toBe('sent');
    expect(calls[0]?.[0]).toEqual({ endpoint: target.endpoint, keys: target.keys });
    expect(JSON.parse(calls[0]?.[1] ?? '')).toEqual({
      title: message.title,
      body: message.body,
      url: message.url,
    });
    expect(calls[0]?.[2]).toMatchObject({ vapidDetails: vapid, urgency: 'high' });
  });

  it('expired subscriptions are gone; other failures are errors', async () => {
    const failing = (statusCode: number) =>
      new WebPushChannel(vapid, () =>
        Promise.reject(Object.assign(new Error('push'), { statusCode })),
      );
    await expect(failing(410).send(target, message)).resolves.toBe('gone');
    await expect(failing(404).send(target, message)).resolves.toBe('gone');
    const error = await failing(503)
      .send(target, message)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExternalServiceError);
    expect(error).toMatchObject({ upstreamStatus: 503 });
  });

  it('generates VAPID keys', () => {
    const keys = WebPushChannel.generateKeys();
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });
});
