import { describe, expect, it } from 'vitest';
import { CandleSeries } from '../core/candle.js';
import { EngineError } from '../core/errors.js';
import { PriceScale } from '../core/price-scale.js';
import { AtrIndicator } from '../indicators/atr.js';
import { PACKAGE_NAME } from '../index.js';
import { seriesOf } from './fixtures.js';

describe('PriceScale', () => {
  const fx = PriceScale.of(5);

  it('converts decimal strings to exact integer points and back', () => {
    expect(fx.toPoints('1.08534')).toBe(108534);
    expect(fx.toPoints('1.1')).toBe(110000);
    expect(fx.toPoints('1.085340')).toBe(108534);
    expect(fx.toPoints('-0.00012')).toBe(-12);
    expect(fx.toPrice(108534)).toBe('1.08534');
    expect(fx.toPrice(12)).toBe('0.00012');
    expect(fx.toPrice(-12)).toBe('-0.00012');
    expect(PriceScale.of(0).toPrice(4210)).toBe('4210');
    expect(PriceScale.of(2).toPoints('2350.5')).toBe(235050);
  });

  it('rejects malformed or over-precise prices', () => {
    expect(() => fx.toPoints('1.085341')).toThrow(EngineError);
    expect(() => fx.toPoints('abc')).toThrow(/Not a decimal/);
    expect(() => fx.toPoints('1e5')).toThrow(EngineError);
    expect(() => PriceScale.of(11)).toThrow(EngineError);
    expect(() => fx.toPrice(1.5)).toThrow(EngineError);
  });
});

describe('CandleSeries', () => {
  const candle = (time: number, o: string, h: string, l: string, c: string) => ({
    time,
    open: o,
    high: h,
    low: l,
    close: c,
    volume: 10,
  });

  it('builds bars in points from feed candles', () => {
    const series = CandleSeries.fromCandles([candle(1, '1.1', '1.2', '1.05', '1.15')], 5);
    expect(series.at(0)).toEqual({
      index: 0,
      time: 1,
      open: 110000,
      high: 120000,
      low: 105000,
      close: 115000,
      volume: 10,
    });
    expect(series.length).toBe(1);
  });

  it('rejects unordered times and inconsistent OHLC', () => {
    expect(() =>
      CandleSeries.fromCandles([candle(2, '1', '1', '1', '1'), candle(2, '1', '1', '1', '1')], 0),
    ).toThrow(/ascending/);
    expect(() => CandleSeries.fromCandles([candle(1, '1', '1', '1', '2')], 0)).toThrow(/high\/low/);
    expect(() => seriesOf([]).at(0)).toThrow(EngineError);
  });
});

describe('AtrIndicator', () => {
  it('is null during warm-up, then a Wilder average of true ranges', () => {
    const series = seriesOf([
      [10, 12, 9, 11], // TR 3
      [11, 14, 11, 13], // TR 3
      [13, 13, 7, 8], // TR 6
      [8, 10, 8, 9], // TR 2
    ]);
    const atr = new AtrIndicator(3).detect(series);
    expect(atr[0]).toBeNull();
    expect(atr[1]).toBeNull();
    expect(atr[2]).toBe(4);
    expect(atr[3]).toBeCloseTo((4 * 2 + 2) / 3, 12);
  });

  it('rejects a bad period', () => {
    expect(() => new AtrIndicator(0)).toThrow(EngineError);
  });
});

it('exposes its package name', () => {
  expect(PACKAGE_NAME).toBe('@app/analysis-engine');
});
