import type { Timeframe } from '@app/shared';
import type { OhlcCandle } from '../types.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const price = (points: number): string => (points / 100_000).toFixed(5);

/** Deterministic M1 candles (5-digit prices) from `start`, `count` minutes, skipping `gaps` (minute offsets). */
export function m1Series(
  start: Date,
  count: number,
  gaps: ReadonlySet<number> = new Set(),
): OhlcCandle[] {
  const candles: OhlcCandle[] = [];
  let close = 110_000;
  for (let i = 0; i < count; i++) {
    const open = close;
    close = open + (((i * 7919) % 61) - 30);
    if (gaps.has(i)) continue;
    const high = Math.max(open, close) + ((i * 13) % 9);
    const low = Math.min(open, close) - ((i * 17) % 7);
    candles.push({
      time: new Date(start.getTime() + i * MINUTE),
      open: price(open),
      high: price(high),
      low: price(low),
      close: price(close),
      volume: 1 + (i % 5),
    });
  }
  return candles;
}

/**
 * Independent "broker" aggregation with integer points and a plain bucket
 * function, used to check the resampler (fixed-size and daily buckets only).
 */
export function naiveAggregate(
  m1: readonly OhlcCandle[],
  bucketMs: number,
  offsetMs = 0,
): OhlcCandle[] {
  const points = (s: string): number => Math.round(Number(s) * 100_000);
  const groups = new Map<number, OhlcCandle[]>();
  for (const c of m1) {
    const key = Math.floor((c.time.getTime() + offsetMs) / bucketMs) * bucketMs - offsetMs;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([key, group]) => ({
      time: new Date(key),
      open: group[0]?.open ?? '',
      close: group.at(-1)?.close ?? '',
      high: price(Math.max(...group.map((c) => points(c.high)))),
      low: price(Math.min(...group.map((c) => points(c.low)))),
      volume: group.reduce((v, c) => v + c.volume, 0),
    }));
}

export const TF_MS: Partial<Record<Timeframe, number>> = {
  M2: 2 * MINUTE,
  M3: 3 * MINUTE,
  M5: 5 * MINUTE,
  M10: 10 * MINUTE,
  M15: 15 * MINUTE,
  M30: 30 * MINUTE,
  H1: HOUR,
  H4: 4 * HOUR,
  H6: 6 * HOUR,
  H12: 12 * HOUR,
  D1: DAY,
};
