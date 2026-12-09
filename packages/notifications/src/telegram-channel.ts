import {
  AppError,
  BaseGateway,
  type ChannelTarget,
  type DeliveryResult,
  type INotificationChannel,
  type Logger,
  type NotificationMessage,
} from '@app/core';
import { z } from 'zod';

export interface TelegramOptions {
  botToken: string;
  /** Test seam; production uses global fetch. */
  fetchFn?: typeof fetch;
}

/** The chat is gone for this bot (user blocked it or deleted the chat). */
class TelegramChatGoneError extends AppError {
  constructor() {
    super('Telegram chat is no longer reachable', 410, { code: 'TELEGRAM_CHAT_GONE' });
  }
}

const sendResultSchema = z.object({ ok: z.literal(true) });

/**
 * Telegram Bot API client. The bot token is part of the base URL, which
 * `BaseGateway` never logs. 403 (blocked) / 400 "chat not found" become
 * `TelegramChatGoneError`; 429 and 5xx surface as errors for a later retry.
 */
export class TelegramBotApi extends BaseGateway {
  constructor(logger: Logger, options: TelegramOptions) {
    super(logger, {
      name: 'Telegram',
      baseUrl: `https://api.telegram.org/bot${options.botToken}`,
      timeoutMs: 10_000,
      ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
    });
  }

  /** HTML message, link previews off. */
  async sendMessage(chatId: string, html: string): Promise<void> {
    await this.request('POST', 'sendMessage', {
      body: {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      },
      schema: sendResultSchema,
    });
  }

  protected override mapErrorResponse(status: number, body: unknown): AppError | undefined {
    const description =
      typeof body === 'object' && body !== null && 'description' in body
        ? String(body.description)
        : '';
    if (status === 403 || (status === 400 && /chat not found/i.test(description))) {
      return new TelegramChatGoneError();
    }
    return undefined;
  }
}

/** `INotificationChannel` on the Telegram bot (FR-29). */
export class TelegramChannel implements INotificationChannel {
  readonly channel = 'TELEGRAM' as const;
  readonly api: TelegramBotApi;

  constructor(logger: Logger, options: TelegramOptions) {
    this.api = new TelegramBotApi(logger, options);
  }

  async send(target: ChannelTarget, message: NotificationMessage): Promise<DeliveryResult> {
    if (target.channel !== 'TELEGRAM') throw new Error('TelegramChannel needs a Telegram target');
    try {
      await this.api.sendMessage(target.chatId, TelegramChannel.format(message));
      return 'sent';
    } catch (error) {
      if (error instanceof TelegramChatGoneError) return 'gone';
      throw error;
    }
  }

  static escape(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  static format(message: NotificationMessage): string {
    const lines = [
      `<b>${TelegramChannel.escape(message.title)}</b>`,
      TelegramChannel.escape(message.body),
    ];
    if (message.url !== undefined) {
      lines.push(
        `<a href="${TelegramChannel.escape(message.url).replace(/"/g, '&quot;')}">Open</a>`,
      );
    }
    return lines.join('\n');
  }

  /** `https://t.me/<bot>?start=<token>`; Telegram allows 1-64 chars [A-Za-z0-9_-]. */
  static deepLink(botUsername: string, token: string): string {
    return `https://t.me/${encodeURIComponent(botUsername)}?start=${encodeURIComponent(token)}`;
  }
}

/** The part of a Telegram webhook update we use: `/start <token>` in a private chat. */
const startUpdateSchema = z.object({
  message: z.object({
    chat: z.object({ id: z.union([z.number(), z.string()]), type: z.string() }),
    text: z.string(),
  }),
});

export interface StartCommand {
  chatId: string;
  token: string;
}

export const parseStartCommand = (update: unknown): StartCommand | null => {
  const parsed = startUpdateSchema.safeParse(update);
  if (!parsed.success || parsed.data.message.chat.type !== 'private') return null;
  const match = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})$/.exec(parsed.data.message.text.trim());
  if (!match?.[1]) return null;
  return { chatId: String(parsed.data.message.chat.id), token: match[1] };
};
