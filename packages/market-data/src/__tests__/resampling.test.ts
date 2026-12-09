import type { Timeframe } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { CandleResampler } from '../candle-resampler.js';
import { DecimalString } from '../decimal.js';
import { DERIVED_TIMEFRAMES, SOURCE_TIMEFRAME, TimeBuckets } from '../time-buckets.js';
import { DAY, HOUR, m1Series, MINUTE, naiveAggregate, TF_MS } from './candle-fixtures.js';

const at = (iso: string) => new Date(iso);

describe('TimeBuckets', () => {
  const utc = new TimeBuckets();
  const gmt2 = new TimeBuckets({ offsetMinutes: 120, weekStartDay: 0 });

  it('aligns intraday buckets to UTC midnight by default', () => {
    expect(utc.startOf(at('2026-03-04T13:47:00Z'), 'M15')).toEqual(at('2026-03-04T13:45:00Z'));
    expect(utc.startOf(at('2026-03-04T13:47:00Z'), 'H4')).toEqual(at('2026-03-04T12:00:00Z'));
    expect(utc.startOf(at('2026-03-04T13:47:00Z'), 'D1')).toEqual(at('2026-03-04T00:00:00Z'));
    expect(utc.nextStart(at('2026-03-04T12:00:00Z'), 'H4')).toEqual(at('2026-03-04T16:00:00Z'));
  });

  it('aligns to the broker server midnight with an offset (GMT+2)', () => {
    // 21:30 UTC = 23:30 server: still the server day that began 22:00 UTC the day before.
    expect(gmt2.startOf(at('2026-03-04T21:30:00Z'), 'D1')).toEqual(at('2026-03-03T22:00:00Z'));
    expect(gmt2.startOf(at('2026-03-04T22:30:00Z'), 'D1')).toEqual(at('2026-03-04T22:00:00Z'));
    expect(gmt2.startOf(at('2026-03-04T13:47:00Z'), 'H4')).toEqual(at('2026-03-04T10:00:00Z')); // 12:00 server
  });

  it('starts weeks on the broker week day and months on the 1st (server time)', () => {
    // 2026-03-04 is a Wednesday; MT weeks open on Sunday.
    expect(utc.startOf(at('2026-03-04T10:00:00Z'), 'W1')).toEqual(at('2026-03-01T00:00:00Z'));
    expect(
      new TimeBuckets({ offsetMinutes: 0, weekStartDay: 1 }).startOf(
        at('2026-03-04T10:00:00Z'),
        'W1',
      ),
    ).toEqual(at('2026-03-02T00:00:00Z'));
    expect(utc.nextStart(at('2026-03-01T00:00:00Z'), 'W1')).toEqual(at('2026-03-08T00:00:00Z'));
    expect(gmt2.startOf(at('2026-02-28T23:00:00Z'), 'MN1')).toEqual(at('2026-02-28T22:00:00Z')); // March 1st server
    expect(utc.nextStart(at('2026-12-01T00:00:00Z'), 'MN1')).toEqual(at('2027-01-01T00:00:00Z'));
  });

  it('rejects offsets that are not whole hours', () => {
    expect(() => new TimeBuckets({ offsetMinutes: 90, weekStartDay: 0 })).toThrow(/whole hours/);
    expect(() => new TimeBuckets({ offsetMinutes: 0, weekStartDay: 7 })).toThrow();
  });

  it('every derived timeframe nests in its source', () => {
    for (const tf of DERIVED_TIMEFRAMES) {
      expect(SOURCE_TIMEFRAME[tf]).toBeDefined();
    }
  });
});

describe('DecimalString', () => {
  it('compares exactly regardless of trailing zeros', () => {
    expect(DecimalString.compare('1.1', '1.10000')).toBe(0);
    expect(DecimalString.compare('1.00001', '1.00002')).toBe(-1);
    expect(DecimalString.max('2350.5', '2350.49')).toBe('2350.5');
    expect(DecimalString.min('-0.1', '0.05')).toBe('-0.1');
    expect(() => DecimalString.compare('abc', '1')).toThrow();
  });
});

describe('CandleResampler (M1 → every timeframe)', () => {
  const start = at('2026-03-01T00:00:00Z');
  const m1 = m1Series(start, 3 * 24 * 60, new Set([5, 6, 7, 600, 2000])); // three days with gaps
  const now = new Date(start.getTime() + 3 * DAY);

  for (const [tf, ms] of Object.entries(TF_MS) as [Timeframe, number][]) {
    it(`${tf} matches an independent aggregation of the same M1 candles`, () => {
      const resampler = new CandleResampler(new TimeBuckets());
      expect(resampler.all(m1, tf, start, now)).toEqual(naiveAggregate(m1, ms));
    });
  }

  it('respects the broker offset (GMT+3 daily candles)', () => {
    const resampler = new CandleResampler(new TimeBuckets({ offsetMinutes: 180, weekStartDay: 0 }));
    const from = at('2026-03-01T21:00:00Z');
    const expected = naiveAggregate(m1, DAY, 3 * HOUR).filter(
      (c) => c.time >= from && c.time.getTime() + DAY <= now.getTime(),
    );
    expect(resampler.all(m1, 'D1', from, now)).toEqual(expected);
  });

  it('building in steps (M1 → H1 → H4) equals building directly (M1 → H4)', () => {
    const resampler = new CandleResampler();
    const h1 = resampler.all(m1, 'H1', start, now);
    expect(resampler.all(h1, 'H4', start, now)).toEqual(resampler.all(m1, 'H4', start, now));
  });

  it('skips the still-open bucket and partial buckets before `from`', () => {
    const resampler = new CandleResampler();
    const early = new Date(start.getTime() + 100 * MINUTE + 30_000);
    const m5 = resampler.all(m1.slice(0, 103), 'M5', new Date(start.getTime() + 2 * MINUTE), early);
    expect(m5[0]?.time).toEqual(new Date(start.getTime() + 5 * MINUTE)); // 00:00 bucket started before `from`
    expect(m5.at(-1)?.time).toEqual(new Date(start.getTime() + 95 * MINUTE)); // 01:40 bucket still open
  });

  it('W1 and MN1 come from D1 candles', () => {
    const resampler = new CandleResampler();
    const d1 = m1Series(at('2026-01-01T00:00:00Z'), 70).map((c, i) => ({
      ...c,
      time: new Date(at('2026-01-01T00:00:00Z').getTime() + i * DAY),
    }));
    const months = resampler.all(d1, 'MN1', at('2026-01-01T00:00:00Z'), at('2026-03-15T00:00:00Z'));
    expect(months.map((c) => c.time.toISOString())).toEqual([
      '2026-01-01T00:00:00.000Z',
      '2026-02-01T00:00:00.000Z',
    ]);
    expect(months[0]?.open).toBe(d1[0]?.open);
    expect(months[0]?.close).toBe(d1[30]?.close);
    expect(months[0]?.volume).toBe(d1.slice(0, 31).reduce((v, c) => v + c.volume, 0));
    const weeks = resampler.all(d1, 'W1', at('2026-01-04T00:00:00Z'), at('2026-03-15T00:00:00Z'));
    expect(weeks[0]?.time.toISOString()).toBe('2026-01-04T00:00:00.000Z'); // Sunday
    expect(weeks[0]?.open).toBe(d1[3]?.open);
    expect(weeks[0]?.close).toBe(d1[9]?.close);
  });
});
