import { describe, expect, it } from 'vitest';
import { RangeConfig } from '../config/range-config.js';
import type { CandleSeries } from '../core/candle.js';
import { EngineError } from '../core/errors.js';
import { AtrIndicator } from '../indicators/atr.js';
import { BollingerRangeDetector } from '../ranges/bollinger-range-detector.js';
import { DealingRange, PremiumDiscount } from '../ranges/premium-discount.js';
import { RangeDetector } from '../ranges/range-detector.js';
import type { TradingRange } from '../ranges/types.js';
import { StructureAnalyzer } from '../structure/structure-analyzer.js';
import { SwingDetector } from '../structure/swing-detector.js';
import { legs, noAtr, prefix, seriesOf, type Row } from './fixtures.js';

/** 21 bars bouncing between 100 and 110 (three touches of each side). */
const BOX = legs([105, 110, 100, 110, 100, 110, 100, 105], 3);

const detectOn = (series: CandleSeries, params: object = {}) =>
  new RangeDetector(RangeConfig.parse(params)).detect({
    series,
    atr: new AtrIndicator(3).detect(series),
  });
const detect = (rows: Row[], params: object = {}) => detectOn(seriesOf(rows), params);
const only = (ranges: TradingRange[]): TradingRange => {
  expect(ranges).toHaveLength(1);
  return ranges[0] as TradingRange;
};

describe('RangeDetector – significant range (§6)', () => {
  it('forms once 20 candles touch the high and the low at least twice each', () => {
    const range = only(detect(BOX));
    expect(range).toMatchObject({
      top: 110,
      bottom: 100,
      startIndex: 0,
      endIndex: null,
      breakout: null,
    });
    expect(range.createdAt).toBe(19);
    expect(range.topTouches).toBeGreaterThanOrEqual(2);
    expect(range.bottomTouches).toBeGreaterThanOrEqual(2);
  });

  it('needs minRangeCandles candles and minTouches per side', () => {
    expect(detect(BOX, { minRangeCandles: 22 })).toEqual([]);
    expect(detect(BOX, { minTouches: 4 })).toEqual([]);
  });

  it('rejects ranges taller than rangeMaxAtr × ATR', () => {
    expect(detect(BOX, { rangeMaxAtr: 1 })).toEqual([]);
  });

  it('a trend is not a range', () => {
    expect(detect(legs([100, 120, 110, 130, 120, 140, 130, 150], 3))).toEqual([]);
  });
});

describe('RangeDetector – deviation and breakout (§6)', () => {
  // Height 10 ⇒ a deviation may go 2.5 points outside.
  it('a wick ≤ 25% outside that closes back inside is a deviation', () => {
    const range = only(detect([...BOX, [105, 106, 98, 101], [101, 104, 101, 103]]));
    expect(range.deviations).toEqual([{ side: 'down', startIndex: 21, endIndex: 21, extreme: 98 }]);
    expect(range.breakout).toBeNull();
  });

  it('a close outside that comes back within 3 candles is a deviation', () => {
    const range = only(detect([...BOX, [101, 101, 98, 99], [99, 100, 98, 99], [99, 104, 99, 103]]));
    expect(range.deviations).toEqual([{ side: 'down', startIndex: 21, endIndex: 23, extreme: 98 }]);
    expect(range.breakout).toBeNull();
  });

  it('a close further than 25% outside is a breakout', () => {
    const range = only(detect([...BOX, [108, 114, 107, 113]]));
    expect(range).toMatchObject({
      endIndex: 20,
      breakout: { index: 21, direction: 'up' },
      deviations: [],
    });
  });

  it('staying outside for more than 3 candles is a breakout', () => {
    const outside: Row = [101, 101, 98, 99];
    const range = only(detect([...BOX, outside, outside, outside, outside]));
    expect(range.breakout).toEqual({ index: 24, direction: 'down' });
    expect(range.endIndex).toBe(23);
  });

  it('a new range can form after a breakout', () => {
    const second = legs([125, 130, 120, 130, 120, 130, 120, 125], 3);
    const ranges = detect([...BOX, [108, 118, 107, 117], [117, 126, 116, 125], ...second]);
    expect(ranges.map((r) => [r.top, r.bottom])).toEqual([
      [110, 100],
      [130, 120],
    ]);
    expect(ranges[1]?.startIndex).toBeGreaterThanOrEqual(ranges[0]?.breakout?.index ?? 0);
  });

  it('feeds the zone builder (active range ends at the last bar)', () => {
    const series = seriesOf(BOX);
    expect(RangeDetector.asZoneInputs(detectOn(series), series.length - 1)).toEqual([
      { startIndex: 0, endIndex: 20, top: 110, bottom: 100 },
    ]);
  });

  it('never repaints: a prefix sees the same ranges, deviations and breakouts before its end', () => {
    const series = seriesOf([
      ...BOX,
      [105, 106, 98, 101],
      [101, 109, 101, 108],
      [108, 114, 107, 113],
      [113, 126, 112, 125],
      ...legs([125, 130, 120, 130, 120, 130, 120, 125], 3),
    ]);
    const full = detectOn(series);
    expect(full).toHaveLength(2);
    for (let k = 1; k <= series.length; k++) {
      const seen = detectOn(prefix(series, k));
      expect(seen.map((r) => [r.id, r.top, r.bottom])).toEqual(
        full.filter((r) => r.createdAt < k).map((r) => [r.id, r.top, r.bottom]),
      );
      for (const r of seen) {
        const f = full.find((x) => x.id === r.id);
        expect(r.deviations).toEqual(f?.deviations.filter((d) => d.endIndex < k));
        expect(r.breakout).toEqual(f?.breakout && f.breakout.index < k ? f.breakout : null);
      }
    }
  });
});

describe('PremiumDiscount and dealing range (§6)', () => {
  const pd = new PremiumDiscount();
  const range = { top: 200, bottom: 100 };

  it('locates price by 50% EQ and 25% / 75% extremes', () => {
    expect(pd.locate(190, range)).toBe('extreme-premium');
    expect(pd.locate(160, range)).toBe('premium');
    expect(pd.locate(150, range)).toBe('equilibrium');
    expect(pd.locate(140, range)).toBe('discount');
    expect(pd.locate(110, range)).toBe('extreme-discount');
    expect(pd.locate(175, range)).toBe('premium'); // boundary belongs to the inner band
    expect(PremiumDiscount.position(125, range)).toBe(0.25);
  });

  it('dealing range in a trend = protected level → extreme since it', () => {
    const series = seriesOf(legs([100, 120, 110, 130, 120, 140, 130]));
    const swings = new SwingDetector({ n: 2, minSwingAtr: 0 }).detect({
      series,
      atr: noAtr(series),
    });
    const structure = new StructureAnalyzer().detect({ series, swings });
    expect(DealingRange.current(series, structure, [])).toEqual({ top: 140, bottom: 120 });
  });

  it('when ranging, the active significant range is the dealing range', () => {
    const series = seriesOf(BOX);
    const structure = new StructureAnalyzer().detect({ series, swings: [] });
    expect(DealingRange.current(series, structure, detectOn(series))).toEqual({
      top: 110,
      bottom: 100,
    });
    expect(DealingRange.current(series, structure, [])).toBeNull();
  });
});

describe('BollingerRangeDetector (§7)', () => {
  const config = RangeConfig.parse({
    bollinger: { period: 5, regimeLookback: 20, regimePercentile: 30 },
  });

  it('computes BB(period, 2σ) on closes after warm-up', () => {
    const series = seriesOf(legs([100, 110, 100, 110], 5));
    const { bands } = new BollingerRangeDetector(config).detect(series);
    expect(bands.slice(0, 4)).toEqual([null, null, null, null]);
    const closes = [102, 104, 106, 108, 110];
    const mean = closes.reduce((a, b) => a + b) / 5;
    const sd = Math.sqrt(closes.reduce((a, c) => a + (c - mean) ** 2, 0) / 5);
    expect(bands[4]).toMatchObject({ middle: mean });
    expect(bands[4]?.upper).toBeCloseTo(mean + 2 * sd, 10);
    expect(bands[4]?.lower).toBeCloseTo(mean - 2 * sd, 10);
  });

  it('flags a squeeze as ranging and signals a close back inside after a close outside', () => {
    // Wide swings, then a tight squeeze with one spike down that closes back in.
    const squeeze = RangeConfig.parse({
      bollinger: { period: 10, regimeLookback: 30, regimePercentile: 30 },
    });
    const rows: Row[] = [
      ...legs([100, 130, 100, 130, 100, 130], 3),
      ...Array.from({ length: 20 }, (_, i): Row =>
        i % 2 === 0 ? [115, 116, 114, 116] : [116, 116, 114, 115],
      ),
      [115, 115, 100, 101], // closes far below the lower band
      [101, 116, 101, 115], // back inside
    ];
    const series = seriesOf(rows);
    const result = new BollingerRangeDetector(squeeze).detect(series);
    const last = series.length - 1;
    expect(result.bands[last - 2]?.ranging).toBe(true);
    expect(result.signals).toContainEqual({ index: last, direction: 'up', outsideIndex: last - 1 });
  });

  it('no signal outside a ranging regime', () => {
    const rows: Row[] = [
      ...legs([100, 130, 100, 130, 100, 130, 100], 3),
      [100, 100, 80, 81],
      [81, 101, 81, 100],
    ];
    const result = new BollingerRangeDetector(config).detect(seriesOf(rows));
    expect(result.signals).toEqual([]);
  });

  it('never repaints: a prefix sees the same bands and signals', () => {
    const squeeze = RangeConfig.parse({ bollinger: { period: 10, regimeLookback: 30 } });
    const series = seriesOf([
      ...legs([100, 130, 100, 130, 100, 130], 3),
      ...Array.from({ length: 20 }, (_, i): Row =>
        i % 2 === 0 ? [115, 116, 114, 116] : [116, 116, 114, 115],
      ),
      [115, 115, 100, 101],
      [101, 116, 101, 115],
      ...legs([115, 120, 110, 120], 2),
    ]);
    const detector = new BollingerRangeDetector(squeeze);
    const full = detector.detect(series);
    expect(full.signals.length).toBeGreaterThan(0);
    for (let k = 1; k <= series.length; k++) {
      const seen = detector.detect(prefix(series, k));
      expect(seen.bands).toEqual(full.bands.slice(0, k));
      expect(seen.signals).toEqual(full.signals.filter((sig) => sig.index < k));
    }
  });

  it('rejects invalid params', () => {
    expect(() => RangeConfig.parse({ bollinger: { period: 1 } })).toThrow(EngineError);
    expect(() => RangeConfig.parse({ extremePct: 60 })).toThrow(EngineError);
  });
});
