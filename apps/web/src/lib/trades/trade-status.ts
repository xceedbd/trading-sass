import type { TradeDto } from '@app/shared';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger';

const STATUS: Record<TradeDto['status'], { label: string; tone: StatusTone }> = {
  QUEUED: { label: 'Sending', tone: 'warning' },
  PENDING: { label: 'Pending order', tone: 'warning' },
  OPEN: { label: 'Open', tone: 'success' },
  PARTIALLY_CLOSED: { label: 'Half closed at 1:2', tone: 'success' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  FAILED: { label: 'Not confirmed', tone: 'danger' },
};

export function tradeStatus(trade: Pick<TradeDto, 'status'>): { label: string; tone: StatusTone } {
  return STATUS[trade.status];
}

/** Trades still on the broker (open positions and pending orders). */
export function isLive(trade: Pick<TradeDto, 'status'>): boolean {
  return ['QUEUED', 'PENDING', 'OPEN', 'PARTIALLY_CLOSED'].includes(trade.status);
}

/**
 * Net result of a closed trade (profit + commission + swap) as a 2-decimal
 * string, added in integer cents so no float rounding creeps in.
 */
export function netResult(trade: Pick<TradeDto, 'profit' | 'commission' | 'swap'>): string | null {
  if (trade.profit === null) return null;
  const cents = [trade.profit, trade.commission, trade.swap].reduce<bigint>(
    (sum, v) => sum + toCents(v ?? '0'),
    0n,
  );
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function toCents(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) return 0n;
  const [, sign = '', whole = '0', fraction = ''] = match;
  // Money is stored with 2 decimals; anything beyond is truncated.
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  return sign === '-' ? -cents : cents;
}
