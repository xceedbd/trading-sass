import { describe, expect, it } from 'vitest';
import {
  SignalLifecycle,
  type LifecycleBar,
  type LifecycleLevels,
  type LifecycleState,
} from '../pipeline/signal-lifecycle.js';

const buy: LifecycleLevels = {
  direction: 'BUY',
  entry: 100,
  stopLoss: 90,
  takeProfit1: 120,
  takeProfit: 140,
  expiresAt: 10,
};
const sell: LifecycleLevels = {
  ...buy,
  direction: 'SELL',
  stopLoss: 110,
  takeProfit1: 80,
  takeProfit: 60,
};
const bar = (i: number, high: number, low: number): LifecycleBar => ({
  time: i,
  closeTime: i + 1,
  high,
  low,
});
const run = (levels: LifecycleLevels, bars: LifecycleBar[]): LifecycleState[] => {
  const states: LifecycleState[] = [];
  let state = SignalLifecycle.initial();
  for (const b of bars) {
    state = SignalLifecycle.step(levels, state, b);
    states.push(state);
  }
  return states;
};

describe('SignalLifecycle', () => {
  it('PENDING → TRIGGERED → TP1_HIT → TP_HIT', () => {
    const states = run(buy, [
      bar(0, 110, 101),
      bar(1, 105, 99),
      bar(2, 125, 101),
      bar(3, 141, 115),
    ]);
    expect(states.map((s) => s.status)).toEqual(['PENDING', 'TRIGGERED', 'TP1_HIT', 'TP_HIT']);
    const last = states.at(-1);
    expect(last).toEqual({
      status: 'TP_HIT',
      triggeredAt: 1,
      tp1At: 3,
      closedAt: 4,
      exitPrice: 140,
    });
    if (last) expect(SignalLifecycle.resultR(buy, last, 140)).toBe(3);
  });

  it('TP1 then back to entry ⇒ BREAKEVEN (+1R); final states never change', () => {
    const states = run(buy, [bar(0, 101, 99), bar(1, 121, 105), bar(2, 110, 100), bar(3, 200, 50)]);
    expect(states.map((s) => s.status)).toEqual(['TRIGGERED', 'TP1_HIT', 'BREAKEVEN', 'BREAKEVEN']);
    const last = states.at(-1);
    if (last) expect(SignalLifecycle.resultR(buy, last, 100)).toBe(1);
  });

  it('SELL: stop loss = −1R; a fill bar through the stop is SL_HIT at once', () => {
    const states = run(sell, [bar(0, 101, 99), bar(1, 111, 100)]);
    expect(states.map((s) => s.status)).toEqual(['TRIGGERED', 'SL_HIT']);
    const last = states.at(-1);
    if (last) expect(SignalLifecycle.resultR(sell, last, 110)).toBe(-1);
    expect(run(sell, [bar(0, 112, 99)]).map((s) => s.status)).toEqual(['SL_HIT']);
  });

  it('expires when the entry is not hit before expiresAt; costs reduce R', () => {
    const states = run(buy, [bar(0, 110, 101), bar(10, 100, 95)]);
    expect(states.at(-1)).toMatchObject({ status: 'EXPIRED', closedAt: 10, triggeredAt: null });
    expect(SignalLifecycle.resultR(buy, SignalLifecycle.initial(), 100)).toBeNull();
    expect(SignalLifecycle.isOpen('TP1_HIT')).toBe(true);
    expect(SignalLifecycle.isOpen('EXPIRED')).toBe(false);
    const stopped = run(buy, [bar(0, 101, 89)]).at(-1);
    if (stopped) expect(SignalLifecycle.resultR(buy, stopped, 90, 3)).toBe(-1.3);
  });
});
