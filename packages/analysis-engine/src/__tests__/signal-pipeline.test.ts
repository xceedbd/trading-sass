import type { Timeframe, TradingStyle } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { PriceScale } from '../core/price-scale.js';
import type { Row } from './fixtures.js';
import {
  AXIS,
  DIGITS,
  HTF_ROWS,
  LTF_ROWS,
  ltfStart,
  mirrored,
  styleCandles,
  testConfig,
} from './pipeline-fixtures.js';
import {
  DayPipeline,
  ScalpPipeline,
  StylePipeline,
  SwingPipeline,
  type PipelineInput,
  type PipelineResult,
} from '../pipeline/style-pipeline.js';

const M15 = 15 * 60_000;
const LAST_M15_CLOSE = ltfStart('D1') + LTF_ROWS.length * M15;

const run = (
  overrides: Partial<PipelineInput> = {},
  signal: Record<string, unknown> = {},
  style: TradingStyle = 'DAY',
): PipelineResult =>
  StylePipeline.for(testConfig(signal, style)).run({
    symbol: 'EURUSD',
    digits: DIGITS,
    candles: styleCandles(),
    ...overrides,
  });

const codes = (result: PipelineResult): string[] => result.rejections.map((r) => r.code);

describe('Day pipeline – golden BUY setup', () => {
  it('builds the signal from D1 demand POI → M15 sweep + CHoCH', () => {
    const result = run();
    expect(result.rejections).toEqual([]);
    expect(result.bias.bias).toBe('bullish');
    expect(result.signal).toEqual({
      symbol: 'EURUSD',
      style: 'DAY',
      configVersion: 7,
      direction: 'BUY',
      // M15 pivot zone of the sweep candle (998) up to its body top (1022).
      entryLow: '99.8',
      entryHigh: '102.2',
      entry: '102.2',
      // Sweep wick 998 − ceil(0.1 × ATR) = 997.
      stopLoss: '99.7',
      // TP1 = entry + 2 × risk (25 points).
      takeProfit1: '107.2',
      // Nearest D1 buy-side liquidity: the 1170 swing high.
      takeProfitFinal: '117.0',
      riskReward: '5.92',
      score: 80,
      confluences: [
        { code: 'HTF_BIAS', label: 'HTF bias bullish (score 0.5)', timeframe: 'D1' },
        {
          code: 'PREMIUM_DISCOUNT',
          label: 'Entry in discount of the dealing range',
          timeframe: 'D1',
        },
        {
          code: 'LIQUIDITY_SWEPT',
          label: 'Sell-side liquidity swept inside the POI',
          timeframe: 'M15',
        },
        { code: 'FVG_IN_ZONE', label: 'Entry zone left a fair value gap', timeframe: 'M15' },
        {
          code: 'LTF_CHOCH',
          label: 'Change of character on the entry timeframe',
          timeframe: 'M15',
        },
        { code: 'ZONE_FRESH', label: 'Entry zone not yet tested', timeframe: 'M15' },
      ],
      timeframes: { bias: ['D1'], structure: [], entry: ['M15'] },
      invalidation: '97.0',
      dedupeKey: `EURUSD|DAY|BUY|M15|${String(ltfStart('D1') + 19 * M15)}`,
      createdAtBar: LAST_M15_CLOSE,
      expiresAt: LAST_M15_CLOSE + 720 * 60_000,
    });
    expect(result.scenario).toMatchObject({
      poiTimeframe: 'D1',
      entryTimeframe: 'M15',
      touchIndex: 19,
      trigger: { type: 'CHOCH', direction: 'up', index: 22 },
      target: { source: 'liquidity', timeframe: 'D1', poolId: 'swing:buy:11-11', price: 1170 },
    });
    expect(result.scenario?.poi.id).toBe('pivot-single:demand:7-7');
    expect(result.riskReward).toMatchObject({ risk: 25, reward: 148, meetsMinimum: true });
  });

  it('is deterministic', () => {
    expect(run().signal).toEqual(run().signal);
  });

  it('mirrored candles give the mirrored SELL signal', () => {
    const buy = run().signal;
    const sell = run({
      candles: styleCandles('D1', 'M15', mirrored(HTF_ROWS), mirrored(LTF_ROWS)),
    }).signal;
    if (!buy || !sell) throw new Error('expected both signals');
    const pts = (price: string): number => PriceScale.of(DIGITS).toPoints(price);
    const flipped = (price: string): number => AXIS - pts(price);
    expect(sell.direction).toBe('SELL');
    expect(pts(sell.entryLow)).toBe(flipped(buy.entryHigh));
    expect(pts(sell.entryHigh)).toBe(flipped(buy.entryLow));
    for (const key of [
      'entry',
      'stopLoss',
      'takeProfit1',
      'takeProfitFinal',
      'invalidation',
    ] as const) {
      expect(pts(sell[key]), key).toBe(flipped(buy[key]));
    }
    expect(sell.riskReward).toBe(buy.riskReward);
    expect(sell.confluences.map((c) => c.code)).toEqual(buy.confluences.map((c) => c.code));
  });

  it('entryMode mid enters at the 50 % of the entry zone (rounded away from the stop)', () => {
    const signal = run({}, { entryMode: 'mid' }).signal;
    expect(signal?.entry).toBe('101.0');
    expect(signal?.takeProfit1).toBe('103.6'); // 1010 + 2 × 13
  });

  it('adds the spread beyond the stop loss', () => {
    expect(run({ spreadPoints: 2 }).signal?.stopLoss).toBe('99.5');
  });
});

describe('Day pipeline – no look-ahead', () => {
  const withLtf = (length: number): PipelineResult =>
    run({ candles: styleCandles('D1', 'M15', HTF_ROWS, LTF_ROWS.slice(0, length)) });

  it('no signal before the M15 CHoCH bar closes', () => {
    for (let length = 15; length <= 22; length++) {
      const result = withLtf(length);
      expect(result.signal, `length ${String(length)}`).toBeNull();
      expect(codes(result)).toEqual(['NO_TRIGGER']);
    }
  });

  it('the setup (entry zone, entry, stop) stays the same once the CHoCH has closed', () => {
    const full = run().signal;
    for (let length = 23; length <= LTF_ROWS.length; length++) {
      const signal = withLtf(length).signal;
      expect(signal, `length ${String(length)}`).not.toBeNull();
      expect(signal).toMatchObject({
        dedupeKey: full?.dedupeKey,
        entryLow: full?.entryLow,
        entryHigh: full?.entryHigh,
        entry: full?.entry,
      });
    }
  });

  it('M15 bars before the D1 POI is known never count as a touch', () => {
    // Shift the M15 data so it starts on the POI's own creation day.
    const early = styleCandles('D1', 'M15');
    const shift = ltfStart('D1') - (Date.UTC(2026, 0, 5) + 9 * 86_400_000);
    early.M15 = (early.M15 ?? []).map((c) => ({ ...c, time: c.time - shift }));
    expect(codes(run({ candles: early }))).toEqual(['NO_TRIGGER']);
  });
});

describe('Day pipeline – filters (owner rules)', () => {
  it('rejects when RR to the final TP is below the minimum', () => {
    const result = run({}, { minRiskReward: 6 });
    expect(result.signal).toBeNull();
    expect(codes(result)).toEqual(['LOW_RR']);
    expect(result.rejections[0]?.message).toContain('5.92');
  });

  it('rejects when there are fewer confluences than required', () => {
    const result = run({}, { minConfluences: 7 });
    expect(codes(result)).toEqual(['LOW_CONFLUENCES']);
  });

  it('rejects a wide spread', () => {
    expect(codes(run({ spreadPoints: 3 }, { maxSpreadPoints: 2 }))).toEqual(['SPREAD_TOO_WIDE']);
    expect(run({ spreadPoints: 2 }, { maxSpreadPoints: 2 }).signal).not.toBeNull();
  });

  it('rejects when a signal is already open, and reports every failed filter', () => {
    expect(codes(run({ hasOpenSignal: true }))).toEqual(['OPEN_SIGNAL']);
    expect(codes(run({ hasOpenSignal: true }, { minRiskReward: 10, minConfluences: 10 }))).toEqual([
      'LOW_RR',
      'LOW_CONFLUENCES',
      'OPEN_SIGNAL',
    ]);
  });

  it('neutral bias ⇒ no signal (missing bias timeframes vote 0)', () => {
    const candles = styleCandles();
    delete candles.D1;
    candles.H6 = candles.M15?.slice(0, 10) ?? [];
    const result = run({ candles });
    expect(result.bias.bias).toBe('neutral');
    expect(codes(result)).toEqual(['NEUTRAL_BIAS']);
  });

  it('no entry-timeframe candles ⇒ NO_DATA', () => {
    const candles = styleCandles();
    delete candles.M15;
    expect(codes(run({ candles }))).toEqual(['NO_DATA']);
  });

  it('a stale trigger (older than triggerMaxAgeBars) ⇒ NO_TRIGGER', () => {
    expect(codes(run({}, { triggerMaxAgeBars: 5 }))).toEqual(['NO_TRIGGER']);
  });

  it('an M15 close below the POI cancels the setup', () => {
    const broken: Row[] = [...LTF_ROWS, [1052, 1052, 960, 965]];
    const result = run({ candles: styleCandles('D1', 'M15', HTF_ROWS, broken) });
    expect(result.signal).toBeNull();
  });
});

describe('style pipelines', () => {
  it('the factory picks the class for the config style', () => {
    expect(StylePipeline.for(testConfig({}, 'SCALP'))).toBeInstanceOf(ScalpPipeline);
    expect(StylePipeline.for(testConfig({}, 'DAY'))).toBeInstanceOf(DayPipeline);
    expect(StylePipeline.for(testConfig({}, 'SWING'))).toBeInstanceOf(SwingPipeline);
    expect(() =>
      new SwingPipeline(testConfig({}, 'DAY')).run({ symbol: 'X', digits: 1, candles: {} }),
    ).toThrow(/Config is for DAY/);
  });

  it.each<[TradingStyle, Timeframe, Timeframe, number]>([
    ['SWING', 'D1', 'H1', 7200],
    ['SCALP', 'H4', 'M5', 120],
  ])('%s uses its own timeframes (%s bias, %s entry)', (style, biasTf, entryTf, expiry) => {
    const result = run({ candles: styleCandles(biasTf, entryTf) }, {}, style);
    expect(result.rejections).toEqual([]);
    const signal = result.signal;
    expect(signal).toMatchObject({
      style,
      direction: 'BUY',
      entry: '102.2',
      stopLoss: '99.7',
      takeProfitFinal: '117.0',
      timeframes: { bias: [biasTf], entry: [entryTf] },
    });
    expect((signal?.expiresAt ?? 0) - (signal?.createdAtBar ?? 0)).toBe(expiry * 60_000);
  });

  it('ignores timeframes outside the style', () => {
    const result = run({ candles: styleCandles('D1', 'M1') });
    expect(codes(result)).toEqual(['NO_DATA']);
    expect([...result.analyses.keys()]).toEqual(['D1']);
  });
});
