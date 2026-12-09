import { CandleSeries } from '../core/candle.js';

/** [open, high, low, close] in points. */
export type Row = [number, number, number, number];

const MINUTE = 60_000;
export const T0 = Date.UTC(2026, 0, 5);

/**
 * Straight-line legs through `waypoints`, `steps` bars per leg. Each bar
 * opens at the previous close; high/low are the body (no wicks), so the bar
 * that closes on a waypoint is the swing extreme and sits at index
 * `w * steps - 1` for waypoint w ≥ 1.
 */
export function legs(waypoints: readonly number[], steps = 4): Row[] {
  const rows: Row[] = [];
  let open = waypoints[0] ?? 0;
  for (let w = 1; w < waypoints.length; w++) {
    const from = waypoints[w - 1] ?? 0;
    const to = waypoints[w] ?? 0;
    for (let k = 1; k <= steps; k++) {
      const close = Math.round(from + ((to - from) * k) / steps);
      rows.push([open, Math.max(open, close), Math.min(open, close), close]);
      open = close;
    }
  }
  return rows;
}

export function seriesOf(rows: readonly Row[], digits = 0): CandleSeries {
  return CandleSeries.fromBars(
    rows.map(([open, high, low, close], i) => ({
      time: T0 + i * MINUTE,
      open,
      high,
      low,
      close,
      volume: 100,
    })),
    digits,
  );
}

/** Same bars, only the first `length`. */
export function prefix(series: CandleSeries, length: number): CandleSeries {
  return CandleSeries.fromBars(series.bars.slice(0, length), series.scale.digits);
}

/** ATR array of nulls-free zeros, for tests with the significance filter off. */
export const noAtr = (series: CandleSeries): (number | null)[] => series.bars.map(() => 0);
