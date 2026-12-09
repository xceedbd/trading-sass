import { BaseService, inject, injectable, TOKENS, type IClock, type Logger } from '@app/core';
import type { Notification } from '@app/database';
import {
  parseStartCommand,
  QuietHours,
  TelegramChannel,
  type Preferences,
} from '@app/notifications';
import type {
  NotificationDto,
  NotificationPreferencesDto,
  NotificationSettingsDto,
  PushSubscriptionDto,
  TelegramLinkDto,
} from '@app/shared';
import { createHash, timingSafeEqual } from 'node:crypto';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { ApiConfig } from '../../config/api-env.js';
import { AuthTokenRepository, SecureTokens } from '../auth/index.js';
import { PushUnavailableError, TelegramUnavailableError } from './notifications.errors.js';
import { NotificationsRepository } from './notifications.repository.js';

const LINK_TTL_MS = 15 * 60_000;

export interface TelegramBox {
  readonly channel: TelegramChannel | null;
}

/** Alert settings, Telegram linking (FR-29), browser push subscriptions (FR-30), in-app list. */
@injectable()
export class NotificationsService extends BaseService {
  private readonly botUsername: string | undefined;
  private readonly webhookSecret: string | undefined;
  private readonly vapidPublicKey: string | undefined;
  private readonly telegram: TelegramChannel | null;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(API_TOKENS.Telegram) box: TelegramBox,
    private readonly repo: NotificationsRepository,
    private readonly tokens: SecureTokens,
    private readonly authTokens: AuthTokenRepository,
  ) {
    super(logger);
    this.botUsername = config.get('TELEGRAM_BOT_USERNAME');
    this.webhookSecret = config.get('TELEGRAM_WEBHOOK_SECRET');
    this.vapidPublicKey = config.get('VAPID_PUBLIC_KEY');
    this.telegram = box.channel;
  }

  private get telegramAvailable(): boolean {
    return (
      this.telegram !== null && this.botUsername !== undefined && this.webhookSecret !== undefined
    );
  }

  async settings(userId: string): Promise<NotificationSettingsDto> {
    const [prefs, reach] = await Promise.all([
      this.repo.preferences(userId),
      this.repo.reach(userId),
    ]);
    return {
      preferences: NotificationsService.toDto(prefs),
      telegram: { available: this.telegramAvailable, linked: reach.telegramChatId !== null },
      push: { publicKey: this.vapidPublicKey ?? null, subscriptions: reach.pushCount },
    };
  }

  async savePreferences(
    userId: string,
    dto: NotificationPreferencesDto,
  ): Promise<NotificationSettingsDto> {
    await this.repo.savePreferences(userId, dto);
    return this.settings(userId);
  }

  /** One-time deep link; older open links stop working. */
  async telegramLink(userId: string): Promise<TelegramLinkDto> {
    if (!this.telegramAvailable || this.botUsername === undefined)
      throw new TelegramUnavailableError();
    const now = this.clock.now();
    await this.authTokens.voidOpen(userId, 'TELEGRAM_LINK', now);
    const token = this.tokens.generate();
    const expiresAt = new Date(now.getTime() + LINK_TTL_MS);
    await this.authTokens.create({
      userId,
      type: 'TELEGRAM_LINK',
      tokenHash: this.tokens.hash(token),
      expiresAt,
    });
    return {
      url: TelegramChannel.deepLink(this.botUsername, token),
      expiresAt: expiresAt.toISOString(),
    };
  }

  async unlinkTelegram(userId: string): Promise<void> {
    await this.repo.unlinkTelegram(userId);
  }

  /** Constant-time check of Telegram's X-Telegram-Bot-Api-Secret-Token header. */
  isWebhookSecret(header: string | undefined): boolean {
    if (this.webhookSecret === undefined || header === undefined) return false;
    const digest = (v: string): Buffer => createHash('sha256').update(v).digest();
    return timingSafeEqual(digest(header), digest(this.webhookSecret));
  }

  /**
   * Telegram webhook update: `/start <token>` links the chat to the token's
   * user. Anything else is ignored. Never throws for bad input (Telegram
   * would keep re-sending the update).
   */
  async telegramUpdate(update: unknown): Promise<'linked' | 'invalid_token' | 'ignored'> {
    const command = parseStartCommand(update);
    if (command === null || this.telegram === null) return 'ignored';
    const now = this.clock.now();
    const row = await this.authTokens.findUsable(
      this.tokens.hash(command.token),
      'TELEGRAM_LINK',
      now,
    );
    if (row === null || !(await this.authTokens.consume(row.id, now))) {
      await this.reply(
        command.chatId,
        'This link has expired. Open the app and press "Connect Telegram" again.',
      );
      return 'invalid_token';
    }
    await this.repo.linkTelegram(row.userId, command.chatId);
    this.logger.info({ userId: row.userId }, 'telegram linked');
    await this.reply(command.chatId, 'Connected. You will get your trading alerts here.');
    return 'linked';
  }

  async subscribePush(
    userId: string,
    dto: PushSubscriptionDto,
    userAgent: string | null,
  ): Promise<void> {
    if (this.vapidPublicKey === undefined) throw new PushUnavailableError();
    await this.repo.savePushSubscription(userId, {
      endpoint: dto.endpoint,
      p256dh: dto.keys.p256dh,
      auth: dto.keys.auth,
      userAgent: userAgent?.slice(0, 255) ?? null,
    });
  }

  async unsubscribePush(userId: string, endpoint: string): Promise<void> {
    await this.repo.removePushSubscription(endpoint, userId);
  }

  async latest(userId: string): Promise<NotificationDto[]> {
    return (await this.repo.latestFor(userId, 50)).map((row) =>
      NotificationsService.notificationDto(row),
    );
  }

  private async reply(chatId: string, text: string): Promise<void> {
    try {
      await this.telegram?.api.sendMessage(chatId, TelegramChannel.escape(text));
    } catch (error) {
      this.logger.warn({ err: error }, 'telegram reply failed');
    }
  }

  static toDto(prefs: Preferences): NotificationPreferencesDto {
    const { quietHours, ...rest } = prefs;
    return { ...rest, quietHours: QuietHours.parse(quietHours) };
  }

  static notificationDto(n: Notification): NotificationDto {
    return {
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      signalId: n.signalId,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt?.toISOString() ?? null,
    };
  }
}
