import { describe, expect, it } from 'vitest';
import { EngineError } from '../core/errors.js';
import { AtrIndicator } from '../indicators/atr.js';
import { SwingDetector } from '../structure/swing-detector.js';
import { legs, noAtr, prefix, seriesOf, type Row } from './fixtures.js';

const swingsOf = (rows: Row[], n: number, minSwingAtr = 0, atrPeriod = 3) => {
  const series = seriesOf(rows);
  const atr = minSwingAtr === 0 ? noAtr(series) : new AtrIndicator(atrPeriod).detect(series);
  return new SwingDetector({ n, minSwingAtr }).detect({ series, atr });
};
const brief = (s: { kind: string; index: number; price: number }) =>
  `${s.kind}@${String(s.index)}=${String(s.price)}`;

describe('SwingDetector – fractal swings (§1)', () => {
  it('finds swing highs and lows at fractal extremes, confirmed n bars later', () => {
    const swings = swingsOf(legs([100, 120, 110, 130, 120, 140, 130]), 2);
    expect(swings.map(brief)).toEqual([
      'high@3=120',
      'low@7=110',
      'high@11=130',
      'low@15=120',
      'high@19=140',
    ]);
    expect(swings.map((s) => s.confirmedAt)).toEqual([5, 9, 13, 17, 21]);
    // The last low (bar 23) has no 2 bars to its right yet.
  });

  it('a larger n ignores pullbacks shorter than n bars', () => {
    const rows = legs([100, 120, 117, 140, 100, 80], 2); // 2-bar pullback after 120
    expect(swingsOf(rows, 1).map(brief)).toEqual(['high@1=120', 'low@3=117', 'high@5=140']);
    expect(swingsOf(rows, 3).map(brief)).toEqual(['high@5=140']);
  });

  it('keeps only the first bar of a flat top or bottom', () => {
    const rows: Row[] = [
      [100, 101, 99, 100],
      [100, 105, 100, 104],
      [104, 110, 103, 108],
      [108, 110, 106, 107],
      [107, 108, 100, 101],
      [101, 102, 95, 96],
      [96, 97, 95, 97],
      [97, 99, 96, 98],
    ];
    expect(swingsOf(rows, 2).map(brief)).toEqual(['high@2=110', 'low@5=95']);
  });

  it('never repaints: a prefix sees exactly the swings confirmed inside it', () => {
    const series = seriesOf(legs([100, 130, 112, 150, 120, 160, 90, 125, 105], 5));
    const atr = new AtrIndicator(5).detect(series);
    const detector = new SwingDetector({ n: 2, minSwingAtr: 1 });
    const full = detector.detect({ series, atr });
    expect(full.length).toBeGreaterThan(4);
    for (let k = 1; k <= series.length; k++) {
      const part = prefix(series, k);
      const seen = detector.detect({ series: part, atr: new AtrIndicator(5).detect(part) });
      expect(seen).toEqual(full.filter((s) => s.confirmedAt < k));
    }
  });
});

describe('SwingDetector – significance filter (minSwingAtr)', () => {
  // ATR(3) ≈ 7.5 points here; the 130 → 122 pullback is 8 points (< 2 ATR).
  const rows = legs([100, 130, 122, 160, 100], 4);

  it('drops a swing whose move away is < minSwingAtr × ATR before price trades beyond it', () => {
    expect(swingsOf(rows, 1, 0).map(brief)).toEqual(['high@3=130', 'low@7=122', 'high@11=160']);
    expect(swingsOf(rows, 1, 2).map(brief)).toEqual(['low@7=122', 'high@11=160']);
  });

  it('confirms a swing only once the move reaches the threshold', () => {
    const series = seriesOf(rows);
    const atr = new AtrIndicator(3).detect(series);
    const atr11 = atr[11] ?? 0;
    const [high] = new SwingDetector({ n: 1, minSwingAtr: 3 })
      .detect({ series, atr })
      .filter((s) => s.index === 11);
    // Bars after 160 close 145, 130, 115, 100: first bar whose low is ≥ 3 ATR below 160.
    const expected = [12, 13, 14, 15].find((j) => 160 - series.at(j).low >= 3 * atr11);
    expect(high?.confirmedAt).toBe(expected);
    expect(expected).toBeGreaterThan(12);
  });

  it('skips swings during ATR warm-up when the filter is on', () => {
    const early = legs([100, 110, 90, 120], 2); // swing high at bar 1, ATR(5) not ready
    expect(swingsOf(early, 1, 0.1, 5).some((s) => s.index === 1)).toBe(false);
    expect(swingsOf(early, 1, 0).some((s) => s.index === 1)).toBe(true);
  });

  it('returns only swings from fromIndex on (using earlier bars for the fractal test)', () => {
    const series = seriesOf(legs([100, 120, 110, 130, 120, 140], 4));
    const swings = new SwingDetector({ n: 2, minSwingAtr: 0 }).detect({
      series,
      atr: noAtr(series),
      fromIndex: 7,
    });
    expect(swings.map(brief)).toEqual(['low@7=110', 'high@11=130', 'low@15=120']);
  });

  it('rejects invalid params', () => {
    expect(() => new SwingDetector({ n: 0, minSwingAtr: 1 })).toThrow(EngineError);
    expect(() => new SwingDetector({ n: 2, minSwingAtr: -1 })).toThrow(EngineError);
  });
});

describe('SwingDetector – labels', () => {
  it('labels HH/HL in an uptrend and LH/LL in a downtrend', () => {
    const up = swingsOf(legs([100, 120, 110, 130, 120, 140, 130]), 2);
    expect(up.map((s) => s.label)).toEqual([null, null, 'HH', 'HL', 'HH']);
    const down = swingsOf(legs([140, 120, 130, 110, 120, 100, 110]), 2);
    expect(down.map((s) => s.label)).toEqual([null, null, 'LL', 'LH', 'LL']);
  });

  it('labels equal highs and lows EH/EL', () => {
    const swings = swingsOf(legs([100, 120, 110, 120, 110, 125]), 2);
    expect(swings.map((s) => s.label)).toEqual([null, null, 'EH', 'EL']);
  });
});
