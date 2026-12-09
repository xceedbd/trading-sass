import { EngineConfig, PriceScale, type Candle } from '@app/analysis-engine';
import { TIMEFRAME_MINUTES, type Timeframe } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { BacktestRunner } from '../backtest-runner.js';

type Row = [number, number, number, number];
const T0 = Date.UTC(2026, 0, 5);
const scale = PriceScale.of(1);

/** Same scenario as the engine's golden Day test (analysis-engine signal-pipeline.test.ts). */
const PIVOT: Row[] = [
  [100, 102, 99, 101],
  [101, 104, 100, 103],
  [103, 110, 102, 109],
  [109, 112, 107, 108],
  [108, 109, 104, 105],
  [105, 106, 100, 101],
  [101, 102, 97, 98],
  [100, 101, 97, 98],
  [98, 106, 98, 105],
  [105, 114, 104, 113],
  [113, 116, 111, 115],
  [115, 117, 113, 116],
];
const D1: Row[] = [
  ...PIVOT.map((r) => r.map((p) => p * 10) as Row),
  [1160, 1162, 1080, 1090],
  [1090, 1100, 1060, 1070],
];

function legs(waypoints: readonly number[], steps: number): Row[] {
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

/**
 * M15 reaction in the D1 POI: sweep @19, CHoCH up @22 ⇒ BUY 102.2. At the
 * CHoCH close the ATR buffer is 2 points ⇒ SL 99.6, TP1 107.4, TP 117.0.
 */
const M15_SETUP: Row[] = [
  ...legs([1090, 1050, 1070, 1030, 1045, 1015, 1035], 3),
  [1035, 1036, 1020, 1022],
  [1022, 1024, 998, 1018],
  [1018, 1026, 1016, 1025],
  ...legs([1025, 1060, 1045, 1052], 3),
];

const candles = (rows: readonly Row[], tf: Timeframe, start: number): Candle[] =>
  rows.map(([o, h, l, c], i) => ({
    time: start + i * TIMEFRAME_MINUTES[tf] * 60_000,
    open: scale.toPrice(o),
    high: scale.toPrice(h),
    low: scale.toPrice(l),
    close: scale.toPrice(c),
    volume: 100,
  }));

const M15_START = T0 + D1.length * 86_400_000;
const M15 = 15 * 60_000;

const config = EngineConfig.parse({
  style: 'DAY',
  version: 2,
  params: {
    structure: {
      atrPeriod: 3,
      swingN: { HTF: 2, MTF: 2, LTF: 2 },
      minSwingAtr: 0,
      internalMinSwingAtr: 0,
    },
  },
});

function backtest(m15: readonly Row[], spreadPoints = 0) {
  return new BacktestRunner().run({
    symbol: 'EURUSD',
    digits: 1,
    config,
    candles: { D1: candles(D1, 'D1', T0), M15: candles(m15, 'M15', M15_START) },
    options: { from: M15_START, to: M15_START + m15.length * M15, costs: { spreadPoints } },
  });
}

describe('BacktestRunner', () => {
  it('replays the golden setup: pullback fills 102.2, TP1 then final TP ⇒ +3.85R', () => {
    const m15 = [
      ...M15_SETUP,
      ...legs([1052, 1020, 1080, 1060, 1175], 4), // fill at 1022, TP1 1074, TP 1170
    ];
    const result = backtest(m15);
    expect(result.steps).toBe(m15.length);
    expect(result.trades).toHaveLength(1);
    const trade = result.trades[0];
    expect(trade).toMatchObject({
      symbol: 'EURUSD',
      direction: 'BUY',
      outcome: 'tp',
      entry: '102.2',
      stopLoss: '99.6',
      takeProfit1: '107.4',
      takeProfit: '117.0',
      exitPrice: '117.0',
      // 0.5 × 2R + 0.5 × (148 / 26)R = 1 + 2.85 = 3.85R
      resultR: 3.85,
    });
    // The signal appears when the CHoCH bar (index 22) closes, never earlier.
    expect(trade?.signalTime).toBe(M15_START + 23 * M15);
    expect(result.metrics).toMatchObject({ signals: 1, trades: 1, wins: 1, totalR: 3.85 });
  });

  it('a stop-out is −1R and the same setup is not taken twice', () => {
    const m15 = [...M15_SETUP, ...legs([1052, 1020, 990, 1040, 1050], 4)];
    const result = backtest(m15);
    expect(result.trades.map((t) => [t.outcome, t.resultR])).toEqual([['sl', -1]]);
    expect(result.metrics).toMatchObject({ losses: 1, maxDrawdownR: 1 });
  });

  it('a signal whose entry is never reached expires', () => {
    const m15 = [...M15_SETUP, ...legs([1052, 1060, 1050, 1065], 20)];
    const result = backtest(m15);
    expect(result.trades.map((t) => t.outcome)).toEqual(['expired']);
    expect(result.metrics.trades).toBe(0);
  });

  it('spread widens the stop (engine) and is charged as a cost (simulator)', () => {
    const m15 = [...M15_SETUP, ...legs([1052, 1020, 990, 1040], 4)];
    const trade = backtest(m15, 1).trades[0];
    expect(trade).toMatchObject({ stopLoss: '99.5', outcome: 'sl' });
    // risk 27 points; −27 − 1 spread ⇒ −1.04R
    expect(trade?.resultR).toBe(-1.04);
  });

  it('without entry-timeframe candles nothing runs', () => {
    const result = new BacktestRunner().run({
      symbol: 'EURUSD',
      digits: 1,
      config,
      candles: { D1: candles(D1, 'D1', T0) },
      options: { from: 0, to: M15_START },
    });
    expect(result).toMatchObject({ steps: 0, trades: [], metrics: { signals: 0 } });
  });
});
