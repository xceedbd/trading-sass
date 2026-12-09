import type { Timeframe } from '@app/shared';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const FIXED_MS: Partial<Record<Timeframe, number>> = {
  M1: MINUTE,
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

/** Each timeframe is built from the nearest lower one it nests in. */
export const SOURCE_TIMEFRAME: Readonly<Partial<Record<Timeframe, Timeframe>>> = {
  M2: 'M1',
  M3: 'M1',
  M5: 'M1',
  M10: 'M1',
  M15: 'M1',
  M30: 'M1',
  H1: 'M1',
  H4: 'H1',
  H6: 'H1',
  H12: 'H1',
  D1: 'H1',
  W1: 'D1',
  MN1: 'D1',
};

/** Derived timeframes in build order (sources always come first). */
export const DERIVED_TIMEFRAMES: readonly Timeframe[] = [
  'M2',
  'M3',
  'M5',
  'M10',
  'M15',
  'M30',
  'H1',
  'H4',
  'H6',
  'H12',
  'D1',
  'W1',
  'MN1',
];

export interface BrokerSession {
  /** Broker server time minus UTC, in minutes (e.g. 120 for GMT+2). Whole hours only. */
  offsetMinutes: number;
  /** Day a W1 candle opens on, server time (MT4/MT5: 0 = Sunday). */
  weekStartDay: number;
}

/**
 * Candle buckets the way the broker draws them: intraday and daily buckets
 * align to the broker's server midnight, weeks start on `weekStartDay`,
 * months on the 1st (server time). Times in and out are UTC.
 */
export class TimeBuckets {
  private readonly offsetMs: number;

  constructor(private readonly session: BrokerSession = { offsetMinutes: 0, weekStartDay: 0 }) {
    if (
      !Number.isInteger(session.offsetMinutes) ||
      session.offsetMinutes % 60 !== 0 ||
      Math.abs(session.offsetMinutes) > 14 * 60
    ) {
      throw new Error('Broker offset must be whole hours between −14h and +14h');
    }
    if (
      !Number.isInteger(session.weekStartDay) ||
      session.weekStartDay < 0 ||
      session.weekStartDay > 6
    ) {
      throw new Error('weekStartDay must be 0–6');
    }
    this.offsetMs = session.offsetMinutes * MINUTE;
  }

  /** Open time of the bucket that contains `time`. */
  startOf(time: Date, tf: Timeframe): Date {
    const shifted = time.getTime() + this.offsetMs;
    const fixed = FIXED_MS[tf];
    if (fixed !== undefined) return new Date(Math.floor(shifted / fixed) * fixed - this.offsetMs);
    const day = Math.floor(shifted / DAY) * DAY;
    if (tf === 'W1') {
      const weekday = new Date(day).getUTCDay();
      const back = (weekday - this.session.weekStartDay + 7) % 7;
      return new Date(day - back * DAY - this.offsetMs);
    }
    const d = new Date(day);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - this.offsetMs);
  }

  /** Open time of the next bucket (= close time of this one). */
  nextStart(start: Date, tf: Timeframe): Date {
    const fixed = FIXED_MS[tf];
    if (fixed !== undefined) return new Date(start.getTime() + fixed);
    if (tf === 'W1') return new Date(start.getTime() + 7 * DAY);
    const d = new Date(start.getTime() + this.offsetMs);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - this.offsetMs);
  }

  /** True once the bucket that opened at `start` has ended by `now`. */
  isClosed(start: Date, tf: Timeframe, now: Date): boolean {
    return this.nextStart(start, tf).getTime() <= now.getTime();
  }
}
