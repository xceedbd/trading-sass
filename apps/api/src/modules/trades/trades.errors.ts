import { AppError, ConflictError } from '@app/core';

/** ALLOW_LIVE_TRADING is off and the account is a real-money account. */
export class LiveTradingDisabledError extends AppError {
  constructor() {
    super('Trading on real-money accounts is not enabled yet. Use a demo account.', 403, {
      code: 'LIVE_TRADING_DISABLED',
    });
  }
}

/** Connected with the investor password: signals and monitoring only. */
export class ReadOnlyAccountError extends ConflictError {
  constructor() {
    super('This account is connected read-only. Reconnect it with the master password to trade.');
  }
}

/**
 * No clear answer from the broker. The order may or may not exist, so we do
 * not resend it; the trade is stored as FAILED for the customer to check.
 */
export class TradeUnconfirmedError extends AppError {
  constructor(readonly tradeId: string) {
    super(
      'The broker did not confirm the order. Check your MT terminal before trying again.',
      502,
      { code: 'TRADE_UNCONFIRMED', details: { tradeId } },
    );
  }
}

/** The idempotency key was already used by another customer. */
export class IdempotencyKeyConflictError extends ConflictError {
  constructor() {
    super('This request id was already used. Refresh and try again.');
  }
}
