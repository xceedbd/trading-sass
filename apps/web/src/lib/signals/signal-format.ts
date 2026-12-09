import type { SignalAlertDto, SignalStatus, TradingStyle } from '@app/shared';

export const STYLE_LABELS: Record<TradingStyle, string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing',
};

type Tone = 'neutral' | 'success' | 'warning' | 'danger';

export const STATUS_LABELS: Record<SignalStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for entry', tone: 'neutral' },
  TRIGGERED: { label: 'Entered', tone: 'warning' },
  TP1_HIT: { label: 'TP1 hit', tone: 'success' },
  TP_HIT: { label: 'Target hit', tone: 'success' },
  SL_HIT: { label: 'Stopped out', tone: 'danger' },
  BREAKEVEN: { label: 'Breakeven', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  INVALIDATED: { label: 'Invalidated', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

/** Puts a live signal on top of the first page; a repeat of the same id replaces it. */
export function mergeLiveSignal(
  list: readonly SignalAlertDto[],
  signal: SignalAlertDto,
  max: number,
): SignalAlertDto[] {
  return [signal, ...list.filter((s) => s.id !== signal.id)].slice(0, max);
}

/** "9 Dec, 14:05" in the viewer's time zone. */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}
