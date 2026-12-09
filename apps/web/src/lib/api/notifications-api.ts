import type {
  NotificationDto,
  NotificationPreferencesDto,
  NotificationSettingsDto,
  PushSubscriptionDto,
  TelegramLinkDto,
} from '@app/shared';
import { ApiClient } from './api-client';

/** Alert settings, Telegram linking and browser push subscriptions (F-031). */
export class NotificationsApi extends ApiClient {
  list(): Promise<NotificationDto[]> {
    return this.get('/notifications');
  }

  settings(): Promise<NotificationSettingsDto> {
    return this.get('/notifications/settings');
  }

  savePreferences(dto: NotificationPreferencesDto): Promise<NotificationPreferencesDto> {
    return this.put('/notifications/preferences', dto);
  }

  linkTelegram(): Promise<TelegramLinkDto> {
    return this.post('/notifications/telegram/link');
  }

  unlinkTelegram(): Promise<void> {
    return this.delete('/notifications/telegram');
  }

  subscribePush(dto: PushSubscriptionDto): Promise<void> {
    return this.post('/notifications/push/subscriptions', dto);
  }

  unsubscribePush(endpoint: string): Promise<void> {
    return this.delete('/notifications/push/subscriptions', { body: { endpoint } });
  }
}
