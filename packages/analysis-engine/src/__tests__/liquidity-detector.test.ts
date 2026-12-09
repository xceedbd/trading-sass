import { describe, expect, it } from 'vitest';
import { LiquidityConfig } from '../config/liquidity-config.js';
import type { CandleSeries } from '../core/candle.js';
import { EngineError } from '../core/errors.js';
import { AtrIndicator } from '../indicators/atr.js';
import { LiquidityDetector } from '../liquidity/liquidity-detector.js';
import type { LiquidityPool } from '../liquidity/types.js';
import { SwingDetector } from '../structure/swing-detector.js';
import { legs, prefix, seriesOf, type Row } from './fixtures.js';
import { mirror } from './zone-fixtures.js';

const detectOn = (series: CandleSeries, params: object = {}, timeframeWeight = 1) => {
  const atr = new AtrIndicator(3).detect(series);
  const swings = new SwingDetector({ n: 2, minSwingAtr: 0 }).detect({ series, atr });
  return new LiquidityDetector(LiquidityConfig.parse(params)).detect({
    series,
    atr,
    swings,
    timeframeWeight,
  });
};
const detect = (rows: Row[], params: object = {}, weight = 1) =>
  detectOn(seriesOf(rows), params, weight);
const ofType = (pools: LiquidityPool[], type: LiquidityPool['type']) =>
  pools.filter((p) => p.type === type);

// Highs 120@3 and 120@11 (equal), lows 110@7 and 105@15; last close 112 (bars 0–19).
const EQH = legs([100, 120, 110, 120, 105, 112]);

describe('LiquidityDetector – equal highs / lows (§5)', () => {
  it('groups swing highs within tolerance into one buy-side pool', () => {
    const [pool, ...rest] = ofType(detect(EQH).pools, 'equal');
    expect(rest).toEqual([]);
    expect(pool).toMatchObject({
      id: 'equal:buy:3-11',
      side: 'buy',
      price: 120,
      swingIndexes: [3, 11],
      touches: 2,
      createdAt: 13,
      endedAt: null,
    });
  });

  it('mirrors for equal lows (sell-side)', () => {
    expect(ofType(detect(mirror(EQH)).pools, 'equal')).toMatchObject([
      { id: 'equal:sell:3-11', side: 'sell', price: 80 },
    ]);
  });

  it('uses max(eqToleranceAtr × ATR, eqTolerancePoints)', () => {
    const near = legs([100, 120, 110, 121, 105, 112]);
    expect(ofType(detect(near).pools, 'equal')).toEqual([]); // 1 point > 0.1 ATR
    expect(ofType(detect(near, { eqTolerancePoints: 1 }).pools, 'equal')).toMatchObject([
      { price: 121, touches: 2 },
    ]);
    expect(ofType(detect(near, { eqToleranceAtr: 0.5 }).pools, 'equal')).toHaveLength(1);
  });

  it('does not pair highs when price traded above the first one in between', () => {
    expect(ofType(detect(legs([100, 120, 110, 125, 105, 120, 100])).pools, 'equal')).toEqual([]);
  });
});

describe('LiquidityDetector – sweep vs taken (§4)', () => {
  const equalPool = (tail: Row[], params: object = {}) =>
    detect([...EQH, ...tail], params).pools.find((p) => p.id === 'equal:buy:3-11');

  it('a wick ≥ 0.1 ATR beyond the level that closes back inside is a sweep', () => {
    const result = detect([...EQH, [112, 122, 111, 119]]);
    expect(result.pools.find((p) => p.id === 'equal:buy:3-11')).toMatchObject({
      endedAt: 20,
      outcome: 'swept',
    });
    expect(result.sweeps).toContainEqual({
      index: 20,
      direction: 'up',
      poolId: 'equal:buy:3-11',
      level: 120,
    });
  });

  it('a close beyond the level takes the liquidity (no sweep)', () => {
    const result = detect([...EQH, [112, 123, 111, 121]]);
    expect(result.pools.find((p) => p.id === 'equal:buy:3-11')).toMatchObject({
      endedAt: 20,
      outcome: 'taken',
    });
    expect(result.sweeps.filter((s) => s.poolId === 'equal:buy:3-11')).toEqual([]);
  });

  it('a poke smaller than sweepMinAtr × ATR leaves the pool resting', () => {
    expect(equalPool([[112, 121, 111, 119]], { sweepMinAtr: 0.5 })).toMatchObject({
      endedAt: null,
      outcome: null,
    });
  });

  it('sell-side sweeps point down', () => {
    const result = detect([...mirror(EQH), [88, 89, 78, 81]]);
    expect(result.sweeps).toContainEqual({
      index: 20,
      direction: 'down',
      poolId: 'equal:sell:3-11',
      level: 80,
    });
  });
});

describe('LiquidityDetector – trendline liquidity (§5)', () => {
  // Swing lows 110@9, 115@19, 120@29, 125@39 lie on one rising line (½ point per bar).
  const RISING = legs([100, 130, 110, 140, 115, 150, 120, 160, 125, 155], 5);

  it('finds ≥ 3 swing lows on a rising line as sell-side liquidity', () => {
    const [line, ...rest] = ofType(detect(RISING).pools, 'trendline');
    expect(rest).toEqual([]);
    expect(line).toMatchObject({
      id: 'trendline:sell:9-29',
      side: 'sell',
      swingIndexes: [9, 19, 29, 39],
      touches: 4,
      line: { startIndex: 9, startPrice: 110, endIndex: 29, endPrice: 120 },
      createdAt: 31,
      price: 128, // 110 + (44 − 9) / 2 = 127.5, projected to the last bar and rounded
      endedAt: null,
    });
  });

  it('needs trendlineMinTouches swings', () => {
    expect(ofType(detect(RISING, { trendlineMinTouches: 5 }).pools, 'trendline')).toEqual([]);
  });

  it('rejects a swing off the line by more than trendlineMaxDevAtr × ATR', () => {
    const rows = RISING.map((r, i): Row => (i === 19 ? [r[0], r[1], 112, r[3]] : r));
    expect(ofType(detect(rows).pools, 'trendline')).toEqual([]);
    expect(ofType(detect(rows, { trendlineMaxDevAtr: 1.5 }).pools, 'trendline')).toHaveLength(1);
  });

  it('a close through the line takes it', () => {
    const result = detect([...RISING, ...legs([155, 110], 5)]);
    const line = ofType(result.pools, 'trendline')[0];
    expect(line?.outcome).toBe('taken');
    expect(line?.endedAt).toBeGreaterThan(RISING.length - 1);
  });

  it('falling highs make buy-side trendline liquidity (mirror)', () => {
    expect(ofType(detect(mirror(RISING)).pools, 'trendline')).toMatchObject([
      { id: 'trendline:buy:9-29', side: 'buy' },
    ]);
  });

  it('flat lows are not a trendline (they are equal lows)', () => {
    expect(
      ofType(detect(legs([100, 130, 110, 140, 110, 150, 110, 160], 5)).pools, 'trendline'),
    ).toEqual([]);
  });
});

describe('LiquidityDetector – liquidity map', () => {
  it('lists resting pools above (buy-side) and below (sell-side) the last close, nearest first', () => {
    const { buySide, sellSide } = detect(EQH, {}, 2);
    expect(buySide).toEqual([{ poolId: 'equal:buy:3-11', side: 'buy', price: 120, weight: 4 }]);
    expect(sellSide).toEqual([{ poolId: 'swing:sell:15-15', side: 'sell', price: 105, weight: 2 }]);
  });
});

describe('LiquidityDetector – no look-ahead', () => {
  it('a prefix sees the same pools (by id and creation) as the full run before its end', () => {
    const series = seriesOf(
      legs([100, 130, 110, 140, 120, 150, 130, 160, 140, 155, 120, 150, 150, 120, 150, 100], 5),
    );
    const full = detectOn(series).pools;
    expect(ofType(full, 'trendline').length + ofType(full, 'equal').length).toBeGreaterThanOrEqual(
      2,
    );
    const identity = (p: LiquidityPool) => [p.id, p.createdAt, p.line];
    for (let k = 1; k <= series.length; k++) {
      const seen = detectOn(prefix(series, k));
      expect(seen.pools.map(identity)).toEqual(full.filter((p) => p.createdAt < k).map(identity));
      const ended = full.filter((p) => p.endedAt !== null && p.endedAt < k);
      for (const p of ended) {
        expect(seen.pools.find((q) => q.id === p.id)).toMatchObject({
          endedAt: p.endedAt,
          outcome: p.outcome,
        });
      }
    }
  });
});

describe('LiquidityConfig', () => {
  it('rejects invalid params', () => {
    expect(() => LiquidityConfig.parse({ trendlineMinTouches: 2 })).toThrow(EngineError);
    expect(() => LiquidityConfig.parse({ sweepMinAtr: -1 })).toThrow(EngineError);
  });
});
