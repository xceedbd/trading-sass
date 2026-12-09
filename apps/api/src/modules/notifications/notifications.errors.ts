import { AppError } from '@app/core';

/** Telegram linking is off until the bot token, username and webhook secret are set. */
export class TelegramUnavailableError extends AppError {
  constructor() {
    super('Telegram alerts are not available yet.', 503, {
      code: 'TELEGRAM_UNAVAILABLE',
      // Safe, actionable message for the customer.
      expose: true,
    });
  }
}

export class PushUnavailableError extends AppError {
  constructor() {
    super('Browser notifications are not available yet.', 503, {
      code: 'PUSH_UNAVAILABLE',
      expose: true,
    });
  }
}
