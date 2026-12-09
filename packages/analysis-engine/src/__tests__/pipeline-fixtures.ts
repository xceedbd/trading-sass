import type { Timeframe, TradingStyle } from '@app/shared';
import { TIMEFRAME_MINUTES } from '@app/shared';
import type { Candle } from '../core/candle.js';
import { EngineConfig } from '../config/engine-config.js';
import { PriceScale } from '../core/price-scale.js';
import { T0, legs, type Row } from './fixtures.js';
import { SINGLE_PIVOT, mirror } from './zone-fixtures.js';

export const DIGITS = 1;
const scale = PriceScale.of(DIGITS);

/** Rows (points) → feed candles with decimal-string prices, one every `timeframe`. */
export function candlesOf(rows: readonly Row[], timeframe: Timeframe, start = T0): Candle[] {
  const step = TIMEFRAME_MINUTES[timeframe] * 60_000;
  return rows.map(([open, high, low, close], i) => ({
    time: start + i * step,
    open: scale.toPrice(open),
    high: scale.toPrice(high),
    low: scale.toPrice(low),
    close: scale.toPrice(close),
    volume: 100,
  }));
}

/**
 * Bias timeframe: SINGLE_PIVOT × 10 (swing high 1120, swing low 970,
 * demand pivot candle @7 → zone 970–1000, BOS up @9, swing high 1170 @11),
 * then a two-bar pullback that confirms the 1170 high. 14 closed bars; the entry timeframe starts after them.
 */
export const HTF_ROWS: Row[] = [
  ...SINGLE_PIVOT.map((r) => r.map((p) => p * 10) as Row),
  [1160, 1162, 1080, 1090],
  [1090, 1100, 1060, 1070],
];

/**
 * Entry timeframe inside the POI: downtrend 1090 → … → swing low 1015, bounce to 1035,
 * a sweep candle wicks to 998 (into the D1 demand zone) and closes back
 * above 1015, then a rally breaks the 1035 lower high (CHoCH up) and price
 * pulls back slightly.
 */
export const LTF_ROWS: Row[] = [
  ...legs([1090, 1050, 1070, 1030, 1045, 1015, 1035], 3),
  [1035, 1036, 1020, 1022],
  [1022, 1024, 998, 1018],
  [1018, 1026, 1016, 1025],
  ...legs([1025, 1060, 1045, 1052], 3),
];

export const AXIS = 2000;
export const mirrored = (rows: readonly Row[]): Row[] => mirror(rows, AXIS);

export const testConfig = (
  signal: Record<string, unknown> = {},
  style: TradingStyle = 'DAY',
): EngineConfig =>
  EngineConfig.parse({
    style,
    version: 7,
    params: {
      structure: {
        atrPeriod: 3,
        swingN: { HTF: 2, MTF: 2, LTF: 2 },
        minSwingAtr: 0,
        internalMinSwingAtr: 0,
      },
      signal,
    },
  });

/** Close time of the last HTF bar = open time of the first LTF bar. */
export const ltfStart = (biasTf: Timeframe, htf: readonly Row[] = HTF_ROWS): number =>
  T0 + htf.length * TIMEFRAME_MINUTES[biasTf] * 60_000;

/** One bias timeframe and one entry timeframe; the LTF starts when the HTF data ends. */
export const styleCandles = (
  biasTf: Timeframe = 'D1',
  entryTf: Timeframe = 'M15',
  htf: readonly Row[] = HTF_ROWS,
  ltf: readonly Row[] = LTF_ROWS,
): Partial<Record<Timeframe, Candle[]>> => ({
  [biasTf]: candlesOf(htf, biasTf),
  [entryTf]: candlesOf(ltf, entryTf, ltfStart(biasTf, htf)),
});
