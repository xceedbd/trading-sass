import { describe, expect, it } from 'vitest';
import {
  SIGNAL_RULES,
  STYLE_TIMEFRAMES,
  TIMEFRAMES,
  TIMEFRAME_GROUPS,
  TIMEFRAME_MINUTES,
  TRADE_MANAGEMENT,
} from '../index.js';

describe('trading constants', () => {
  it('keeps the owner rules', () => {
    expect(SIGNAL_RULES).toEqual({ minConfluences: 3, minRiskReward: 3 });
    expect(TRADE_MANAGEMENT).toEqual({
      partialCloseAtR: 2,
      partialClosePct: 50,
      moveSlToEntry: true,
    });
  });

  it('orders timeframes by duration', () => {
    const minutes = TIMEFRAMES.map((tf) => TIMEFRAME_MINUTES[tf]);
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
  });

  it('covers every timeframe exactly once in the HTF/MTF/LTF groups', () => {
    const all = [...TIMEFRAME_GROUPS.HTF, ...TIMEFRAME_GROUPS.MTF, ...TIMEFRAME_GROUPS.LTF];
    expect([...all].sort()).toEqual([...TIMEFRAMES].sort());
  });

  it('uses the confirmed style mapping, bias always above entry', () => {
    expect(STYLE_TIMEFRAMES.DAY).toEqual({
      bias: ['D1', 'H12', 'H6'],
      structure: ['H1', 'M30'],
      entry: ['M15', 'M5'],
    });
    for (const style of Object.values(STYLE_TIMEFRAMES)) {
      const minBias = Math.min(...style.bias.map((tf) => TIMEFRAME_MINUTES[tf]));
      const maxEntry = Math.max(...style.entry.map((tf) => TIMEFRAME_MINUTES[tf]));
      expect(minBias).toBeGreaterThan(maxEntry);
    }
  });
});
