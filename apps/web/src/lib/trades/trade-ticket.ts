import type {
  BrokerAccountDto,
  LotUnavailableReason,
  ManualTradeDto,
  TradePreviewDto,
} from '@app/shared';
import { ApiClientError } from '../api/api-client';

/** Accounts that can send orders: connected with the master password. */
export function tradableAccounts(accounts: readonly BrokerAccountDto[]): BrokerAccountDto[] {
  return accounts.filter((a) => a.accessType === 'TRADING' && a.status === 'CONNECTED');
}

export function accountLabel(a: BrokerAccountDto): string {
  const name = a.label ?? `${a.platform} ${a.login}`;
  return `${name} · ${a.server}${a.isDemo ? ' (demo)' : ''}`;
}

/** Form values from the server's pre-fill; the lot is empty when none could be suggested. */
export function ticketDefaults(preview: TradePreviewDto, idempotencyKey: string): ManualTradeDto {
  return {
    brokerAccountId: preview.brokerAccountId,
    signalId: preview.signalId,
    symbolId: preview.symbolId,
    direction: preview.direction,
    orderType: preview.orderType,
    lot: preview.lot ?? '',
    entry: preview.entry,
    stopLoss: preview.stopLoss,
    takeProfit: preview.takeProfit,
    idempotencyKey,
  };
}

const LOT_REASONS: Record<LotUnavailableReason, string> = {
  BELOW_MIN_LOT:
    'Your risk setting gives less than the broker’s minimum lot. Enter a lot yourself or skip this trade.',
  NO_RATE:
    'We could not convert this symbol’s profit to your account currency. Enter a lot yourself.',
  PAST_STOP: 'Price is already past the stop loss, so no lot is suggested.',
  INVALID_INPUT:
    'The broker’s symbol details look wrong, so no lot is suggested. Enter one yourself.',
};

export function lotHint(preview: TradePreviewDto): string {
  if (preview.lotUnavailable !== null) return LOT_REASONS[preview.lotUnavailable];
  return `${preview.riskPercent}% risk ≈ ${preview.riskAmount ?? '–'} ${preview.currency} with this lot`;
}

/**
 * Keep the same idempotency key only when the outcome is unknown (no answer,
 * or the broker didn't confirm): resending it returns the stored trade instead
 * of a second order. Any clear answer gets a fresh key for the next ticket.
 */
export function keepKeyAfter(error: unknown): boolean {
  return error instanceof ApiClientError && (error.status === 0 || error.status === 502);
}
