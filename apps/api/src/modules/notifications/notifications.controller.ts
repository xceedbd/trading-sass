import { BaseController, injectable, ValidationPipe } from '@app/core';
import {
  notificationPreferencesSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
} from '@app/shared';
import type { Request, Response } from 'express';
import { AuthGuard } from '../auth/index.js';
import { NotificationsService } from './notifications.service.js';

export const TELEGRAM_SECRET_HEADER = 'x-telegram-bot-api-secret-token';

@injectable()
export class NotificationsController extends BaseController {
  constructor(private readonly service: NotificationsService) {
    super();
  }

  readonly list = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.service.latest(AuthGuard.context(res).userId));
  });

  readonly settings = this.handle(async (_req: Request, res: Response) => {
    this.ok(res, await this.service.settings(AuthGuard.context(res).userId));
  });

  readonly savePreferences = this.handle(async (_req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', notificationPreferencesSchema);
    this.ok(res, await this.service.savePreferences(AuthGuard.context(res).userId, dto));
  });

  readonly telegramLink = this.handle(async (_req: Request, res: Response) => {
    this.created(res, await this.service.telegramLink(AuthGuard.context(res).userId));
  });

  readonly unlinkTelegram = this.handle(async (_req: Request, res: Response) => {
    await this.service.unlinkTelegram(AuthGuard.context(res).userId);
    this.noContent(res);
  });

  /** Telegram calls this; only the secret header authenticates it. Always 200 once verified. */
  readonly telegramWebhook = this.handle(async (req: Request, res: Response) => {
    if (!this.service.isWebhookSecret(req.get(TELEGRAM_SECRET_HEADER))) {
      res
        .status(401)
        .json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Bad secret' } });
      return;
    }
    const result = await this.service.telegramUpdate(req.body as unknown);
    this.ok(res, { result });
  });

  readonly subscribePush = this.handle(async (req: Request, res: Response) => {
    const dto = ValidationPipe.get(res, 'body', pushSubscriptionSchema);
    await this.service.subscribePush(
      AuthGuard.context(res).userId,
      dto,
      req.get('user-agent') ?? null,
    );
    this.noContent(res);
  });

  readonly unsubscribePush = this.handle(async (_req: Request, res: Response) => {
    const { endpoint } = ValidationPipe.get(res, 'body', pushUnsubscribeSchema);
    await this.service.unsubscribePush(AuthGuard.context(res).userId, endpoint);
    this.noContent(res);
  });
}
