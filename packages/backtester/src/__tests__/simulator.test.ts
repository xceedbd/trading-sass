import { PriceScale, type SignalCandidate } from '@app/analysis-engine';
import { describe, expect, it } from 'vitest';
import { CandleWindow } from '../candle-window.js';
import { MetricsCalculator } from '../metrics.js';
import { TradeSimulator, type ExecutionBar } from '../trade-simulator.js';
import type { BacktestTrade } from '../types.js';

const scale = PriceScale.of(0);
const MIN = 60_000;

/** BUY 100, SL 90 (risk 10), TP1 120, TP 140 (RR 4), invalidation 85. */
const buy: SignalCandidate = {
  symbol: 'XAU',
  style: 'DAY',
  configVersion: 1,
  direction: 'BUY',
  entryLow: '95',
  entryHigh: '100',
  entry: '100',
  stopLoss: '90',
  takeProfit1: '120',
  takeProfitFinal: '140',
  riskReward: '4.00',
  score: 80,
  confluences: [],
  timeframes: { bias: ['D1'], structure: [], entry: ['M15'] },
  invalidation: '85',
  dedupeKey: 'k',
  createdAtBar: 0,
  expiresAt: 10 * MIN,
};

/** Mirror of `buy` around 200. */
const sell: SignalCandidate = {
  ...buy,
  direction: 'SELL',
  entryLow: '100',
  entryHigh: '105',
  entry: '100',
  stopLoss: '110',
  takeProfit1: '80',
  takeProfitFinal: '60',
  invalidation: '115',
};

const bar = (i: number, high: number, low: number, close = (high + low) / 2): ExecutionBar => ({
  time: i * MIN,
  closeTime: (i + 1) * MIN,
  high,
  low,
  close: Math.round(close),
});

function simulate(
  signal: SignalCandidate,
  bars: ExecutionBar[],
  costs = { spreadPoints: 0, commissionPoints: 0 },
): BacktestTrade | null {
  const sim = new TradeSimulator(scale, costs);
  sim.open(signal, 0);
  for (const b of bars) {
    const done = sim.step(b);
    if (done) return done;
  }
  const last = bars.at(-1);
  return last ? sim.finish(last.close, last.closeTime) : null;
}

describe('TradeSimulator', () => {
  it('fill → TP1 (50 %, stop to entry) → final TP = 0.5 × 2 + 0.5 × 4 = 3R', () => {
    const t = simulate(buy, [
      bar(0, 110, 104),
      bar(1, 105, 99),
      bar(2, 125, 101),
      bar(3, 141, 120),
    ]);
    expect(t).toMatchObject({
      outcome: 'tp',
      entryTime: MIN,
      partialAt: 3 * MIN,
      exitTime: 4 * MIN,
      exitPrice: '140',
      resultR: 3,
    });
  });

  it('stop loss before TP1 = −1R', () => {
    expect(simulate(buy, [bar(0, 101, 99), bar(1, 100, 89)])).toMatchObject({
      outcome: 'sl',
      exitPrice: '90',
      resultR: -1,
    });
  });

  it('back to entry after TP1 = +1R (break-even on the rest)', () => {
    expect(simulate(buy, [bar(0, 101, 99), bar(1, 121, 105), bar(2, 110, 100)])).toMatchObject({
      outcome: 'be',
      exitPrice: '100',
      resultR: 1,
    });
  });

  it('a bar that reaches both the stop and TP1 counts as a stop (conservative)', () => {
    expect(simulate(buy, [bar(0, 101, 99), bar(1, 125, 88)])).toMatchObject({ outcome: 'sl' });
  });

  it('a fill bar that also reaches the stop is a loss', () => {
    expect(simulate(buy, [bar(0, 102, 89)])).toMatchObject({ outcome: 'sl', resultR: -1 });
  });

  it('expires when the entry is not hit before expiresAt', () => {
    const t = simulate(buy, [bar(0, 110, 101), bar(9, 110, 101), bar(10, 100, 95)]);
    expect(t).toMatchObject({
      outcome: 'expired',
      entryTime: null,
      resultR: null,
      exitPrice: null,
    });
  });

  it('a gap through the entry fills at the entry', () => {
    expect(simulate(sell, [bar(0, 99, 95), bar(1, 118, 116, 116)])).toMatchObject({
      outcome: 'sl',
      entryTime: MIN,
      exitPrice: '110',
    });
  });

  it('SELL mirrors BUY', () => {
    const t = simulate(sell, [bar(0, 96, 90), bar(1, 101, 95), bar(2, 99, 75), bar(3, 80, 59)]);
    expect(t).toMatchObject({ outcome: 'tp', exitPrice: '60', resultR: 3 });
    expect(simulate(sell, [bar(0, 101, 99), bar(1, 111, 100)])).toMatchObject({
      outcome: 'sl',
      exitPrice: '110',
      resultR: -1,
    });
  });

  it('charges spread + commission once, in R', () => {
    const t = simulate(buy, [bar(0, 101, 99), bar(1, 100, 89)], {
      spreadPoints: 2,
      commissionPoints: 1,
    });
    expect(t?.resultR).toBe(-1.3);
  });

  it('closes an open trade at the last price when the data ends', () => {
    expect(simulate(buy, [bar(0, 101, 99), bar(1, 108, 102, 105)])).toMatchObject({
      outcome: 'end',
      exitPrice: '105',
      resultR: 0.5,
    });
  });
});

describe('CandleWindow', () => {
  const candle = (time: number) => ({
    time,
    open: '1',
    high: '1',
    low: '1',
    close: '1',
    volume: 1,
  });

  it('gives only candles closed at a time, last `lookback` of them', () => {
    const w = new CandleWindow(
      'M15',
      [0, 15, 30, 45].map((m) => candle(m * MIN)),
    );
    expect(w.closedCount(29 * MIN)).toBe(1);
    expect(w.closedCount(30 * MIN)).toBe(2);
    expect(w.closedAt(60 * MIN, 2).map((c) => c.time)).toEqual([30 * MIN, 45 * MIN]);
  });

  it('a month closes at the next calendar month', () => {
    expect(CandleWindow.closeTime(Date.UTC(2026, 1, 1), 'MN1')).toBe(Date.UTC(2026, 2, 1));
    expect(CandleWindow.closeTime(Date.UTC(2026, 11, 1), 'MN1')).toBe(Date.UTC(2027, 0, 1));
  });
});

describe('MetricsCalculator', () => {
  const trade = (outcome: BacktestTrade['outcome'], resultR: number | null, exitTime: number) =>
    ({ outcome, resultR, exitTime, signal: { riskReward: '4.00' } }) as BacktestTrade;

  it('computes win rate, expectancy, profit factor and drawdown in R', () => {
    const trades = [
      trade('tp', 3, 1),
      trade('sl', -1, 2),
      trade('sl', -1, 3),
      trade('be', 1, 4),
      trade('expired', null, 0),
    ];
    const m = MetricsCalculator.compute(trades, 0, 30.4375 * 86_400_000);
    expect(m).toEqual({
      signals: 5,
      trades: 4,
      wins: 2,
      losses: 2,
      breakeven: 0,
      winRate: 0.5,
      expectancyR: 0.5,
      totalR: 2,
      profitFactor: 2,
      maxDrawdownR: 2,
      avgPlannedRR: 4,
      tradesPerMonth: 4,
      byOutcome: { tp: 1, sl: 2, be: 1, end: 0, expired: 1 },
    });
  });

  it('no trades ⇒ zeros, no profit factor', () => {
    expect(MetricsCalculator.compute([], 0, 1)).toMatchObject({
      trades: 0,
      winRate: 0,
      profitFactor: null,
    });
  });
});
