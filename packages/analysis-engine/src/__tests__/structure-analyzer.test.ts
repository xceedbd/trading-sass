import { describe, expect, it } from 'vitest';
import type { CandleSeries } from '../core/candle.js';
import { AtrIndicator } from '../indicators/atr.js';
import { StructureAnalyzer } from '../structure/structure-analyzer.js';
import { SwingDetector } from '../structure/swing-detector.js';
import type { StructureResult } from '../structure/types.js';
import { legs, noAtr, prefix, seriesOf, type Row } from './fixtures.js';

const analyse = (
  series: CandleSeries,
  breakBy: 'close' | 'wick' = 'close',
  n = 2,
): StructureResult => {
  const swings = new SwingDetector({ n, minSwingAtr: 0 }).detect({ series, atr: noAtr(series) });
  return new StructureAnalyzer({ breakBy }).detect({ series, swings });
};
const brief = (r: StructureResult) =>
  r.events.map(
    (e) =>
      `${e.type}-${e.direction}@${String(e.index)} broke ${String(e.broken.price)} prot ${String(e.protected.price)}`,
  );

describe('StructureAnalyzer – BOS, trend, protected/targeted (§2)', () => {
  // Swings: H120@3 L110@7 H130@11 L120@15 H140@19 (confirmed 2 bars later).
  const uptrend = seriesOf(legs([100, 120, 110, 130, 120, 140, 130]));

  it('marks a bullish BOS on each close above the last confirmed swing high', () => {
    const result = analyse(uptrend);
    expect(brief(result)).toEqual(['BOS-up@10 broke 120 prot 110', 'BOS-up@18 broke 130 prot 120']);
    expect(result.trend).toBe('bullish');
    expect(result.swingTrend).toBe('bullish');
  });

  it('protects the HL that produced the last BOS and targets the latest high', () => {
    const result = analyse(uptrend);
    expect(result.protected).toMatchObject({ index: 15, price: 120, source: 'swing' });
    expect(result.targeted).toMatchObject({ index: 19, price: 140, source: 'swing' });
  });

  it('counts staircasing: consecutive BOS with rising protected lows', () => {
    expect(analyse(uptrend).staircaseCount).toBe(2);
  });

  it('stays ranging until a confirmed swing is broken', () => {
    const result = analyse(seriesOf(legs([100, 120, 110, 119, 111, 118])));
    expect(result.events).toEqual([]);
    expect(result.trend).toBe('ranging');
    expect(result.protected).toBeNull();
    expect(result.targeted).toBeNull();
    expect(result.staircaseCount).toBe(0);
  });

  it('mirrors for a downtrend (bearish BOS, protected LH, targeted low)', () => {
    const result = analyse(seriesOf(legs([140, 120, 130, 110, 120, 100, 110])));
    expect(brief(result)).toEqual([
      'BOS-down@10 broke 120 prot 130',
      'BOS-down@18 broke 110 prot 120',
    ]);
    expect(result.trend).toBe('bearish');
    expect(result.swingTrend).toBe('bearish');
    expect(result.targeted?.price).toBe(100);
    expect(result.staircaseCount).toBe(2);
  });
});

describe('StructureAnalyzer – CHoCH (§2)', () => {
  // Uptrend as above, then 140 → 115 closes below the protected 120 low.
  const reversal = seriesOf(legs([100, 120, 110, 130, 120, 140, 115, 125, 105, 112]));

  it('flips the trend on the first close beyond the protected level', () => {
    const result = analyse(reversal);
    expect(brief(result)).toEqual([
      'BOS-up@10 broke 120 prot 110',
      'BOS-up@18 broke 130 prot 120',
      'CHOCH-down@23 broke 120 prot 140',
      'BOS-down@30 broke 115 prot 125',
    ]);
    expect(result.trend).toBe('bearish');
    expect(result.protected).toMatchObject({ index: 27, price: 125 });
    expect(result.targeted).toMatchObject({ index: 31, price: 105 });
    expect(result.staircaseCount).toBe(1);
  });

  it('after a CHoCH the top of the breaking leg becomes protected', () => {
    const choch = analyse(reversal).events[2];
    expect(choch?.protected).toMatchObject({ index: 19, price: 140, source: 'swing' });
  });

  it('a lower-low pullback that only wicks the protected low is not a CHoCH (close mode) and resets the staircase', () => {
    const rows: Row[] = [
      ...legs([100, 120, 110, 130, 112]), // BOS up @10, protected 110
      [112, 113, 108, 111], // wick below 110, close above
      ...legs([111, 117, 123, 129, 135], 1),
      ...legs([135, 125], 2),
    ];
    const result = analyse(seriesOf(rows));
    expect(brief(result)).toEqual(['BOS-up@10 broke 120 prot 110', 'BOS-up@20 broke 130 prot 108']);
    expect(result.staircaseCount).toBe(1);
    expect(result.trend).toBe('bullish');
  });
});

describe('StructureAnalyzer – break by close vs wick', () => {
  const rows: Row[] = [...legs([100, 120, 110, 118]), [118, 125, 117, 119], [119, 119, 112, 113]];

  it('ignores a wick through the level when breakBy = close', () => {
    expect(analyse(seriesOf(rows), 'close').events).toEqual([]);
  });

  it('counts the wick when breakBy = wick', () => {
    expect(brief(analyse(seriesOf(rows), 'wick'))).toEqual(['BOS-up@12 broke 120 prot 110']);
  });
});

describe('StructureAnalyzer – no look-ahead', () => {
  it('a prefix of the data sees exactly the events before its end', () => {
    const series = seriesOf(legs([100, 130, 112, 150, 120, 160, 90, 125, 105, 140, 118, 150], 5));
    const detector = new SwingDetector({ n: 2, minSwingAtr: 1 });
    const analyzer = new StructureAnalyzer();
    const run = (s: CandleSeries) =>
      analyzer.detect({
        series: s,
        swings: detector.detect({ series: s, atr: new AtrIndicator(5).detect(s) }),
      });
    const full = run(series);
    expect(full.events.length).toBeGreaterThanOrEqual(3);
    for (let k = 1; k <= series.length; k++) {
      expect(run(prefix(series, k)).events).toEqual(full.events.filter((e) => e.index < k));
    }
  });

  it('a swing cannot be broken by the bar that confirms it', () => {
    // H120@3 is confirmed at bar 5; bar 5 itself must not count as a break.
    const result = analyse(seriesOf(legs([100, 120, 110, 130])));
    expect(result.events[0]?.index).toBeGreaterThan(5);
  });
});

describe('StructureAnalyzer – fromIndex (internal leg)', () => {
  it('ignores swings and bars before fromIndex', () => {
    const series = seriesOf(legs([100, 120, 110, 130, 120, 140, 130]));
    const swings = new SwingDetector({ n: 2, minSwingAtr: 0 }).detect({
      series,
      atr: noAtr(series),
    });
    const result = new StructureAnalyzer().detect({ series, swings, fromIndex: 12 });
    expect(result.swings.every((s) => s.index >= 12)).toBe(true);
    expect(brief(result)).toEqual([]);
    expect(result.trend).toBe('ranging');
  });
});
