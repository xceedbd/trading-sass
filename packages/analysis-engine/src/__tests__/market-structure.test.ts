import { describe, expect, it } from 'vitest';
import { StructureConfig } from '../config/structure-config.js';
import { EngineError } from '../core/errors.js';
import { BiasVoter } from '../structure/bias-voter.js';
import { MarketStructureDetector } from '../structure/market-structure-detector.js';
import { legs, seriesOf, type Row } from './fixtures.js';

describe('StructureConfig', () => {
  it('defaults follow DETECTION_RULES §1–2', () => {
    const config = StructureConfig.defaults();
    expect(config.params).toMatchObject({
      internalSwingN: 1,
      minSwingAtr: 1,
      atrPeriod: 14,
      breakBy: 'close',
      biasNeutralThreshold: 0.3,
    });
    expect(config.biasWeightsFor('SWING')).toEqual({ MN1: 0.2, W1: 0.3, D1: 0.5 });
  });

  it('maps fractal size by timeframe group: HTF 5, MTF 3, LTF 2', () => {
    const config = StructureConfig.defaults();
    expect(['MN1', 'D1', 'H6'].map((tf) => config.swingNFor(tf as 'D1'))).toEqual([5, 5, 5]);
    expect(['H4', 'H1', 'M30'].map((tf) => config.swingNFor(tf as 'H1'))).toEqual([3, 3, 3]);
    expect(['M15', 'M10', 'M1'].map((tf) => config.swingNFor(tf as 'M1'))).toEqual([2, 2, 2]);
  });

  it('accepts partial overrides and rejects invalid params', () => {
    const config = StructureConfig.parse({ swingN: { LTF: 3 }, breakBy: 'wick' });
    expect(config.params.swingN).toEqual({ HTF: 5, MTF: 3, LTF: 3 });
    expect(config.params.breakBy).toBe('wick');
    expect(() => StructureConfig.parse({ swingN: { LTF: 0 } })).toThrow(EngineError);
    expect(() => StructureConfig.parse({ breakBy: 'body' })).toThrow(EngineError);
    expect(() => StructureConfig.parse({ biasWeights: { SWING: { D1: 0.5, W1: 0.2 } } })).toThrow(
      /sum to 1/,
    );
  });
});

describe('BiasVoter (§2 overall bias)', () => {
  const voter = new BiasVoter();

  it('is the sign of the weighted vote', () => {
    const vote = voter.detect({
      style: 'SWING',
      trends: { MN1: 'bullish', W1: 'bullish', D1: 'bearish' },
    });
    expect(vote.score).toBe(0);
    expect(vote.bias).toBe('neutral');
    expect(
      voter.detect({ style: 'SWING', trends: { MN1: 'bearish', W1: 'bullish', D1: 'bullish' } }),
    ).toMatchObject({
      bias: 'bullish',
      score: 0.6,
    });
    expect(
      voter.detect({ style: 'SWING', trends: { MN1: 'bullish', W1: 'bearish', D1: 'bearish' } }),
    ).toMatchObject({
      bias: 'bearish',
      score: -0.6,
    });
  });

  it('is neutral when |score| < 0.3 and directional at exactly 0.3', () => {
    expect(
      voter.detect({ style: 'SWING', trends: { MN1: 'bullish', W1: 'ranging', D1: 'ranging' } })
        .bias,
    ).toBe('neutral');
    const edge = voter.detect({
      style: 'SWING',
      trends: { MN1: 'bearish', W1: 'ranging', D1: 'bullish' },
    });
    expect(edge.score).toBe(0.3);
    expect(edge.bias).toBe('bullish');
  });

  it('a missing timeframe votes 0, and the vote uses the style weights', () => {
    const vote = voter.detect({ style: 'DAY', trends: { D1: 'bullish' } });
    expect(vote.contributions).toEqual({ D1: 0.5, H12: 0, H6: 0 });
    expect(vote.bias).toBe('bullish');
    expect(voter.detect({ style: 'SCALP', trends: {} }).bias).toBe('neutral');
  });
});

describe('MarketStructureDetector', () => {
  const config = StructureConfig.parse({ atrPeriod: 3, minSwingAtr: 0, internalMinSwingAtr: 0 });

  it('uses the timeframe fractal size for external structure', () => {
    const series = seriesOf(legs([100, 120, 110, 130, 120, 140, 130]));
    const ltf = new MarketStructureDetector(config).detect({ series, timeframe: 'M5' });
    expect(ltf.external.events).toHaveLength(2);
    expect(ltf.external.trend).toBe('bullish');
    expect(ltf.external.swings).toHaveLength(5);
    // n = 5 needs 5 bars each side: with 4-bar legs only the 130 high qualifies on H12.
    const htf = new MarketStructureDetector(config).detect({ series, timeframe: 'H12' });
    expect(htf.external.swings.map((s) => `${s.kind}@${String(s.index)}`)).toEqual(['high@11']);
  });

  it('analyses internal structure (n = 1) from the current leg start', () => {
    // External (n=2): uptrend, protected low 120 @15. Inside the last leg a
    // 1-bar pullback creates internal swings that external n=2 cannot see.
    const rows: Row[] = [
      ...legs([100, 120, 110, 130, 120, 140], 4),
      ...legs([140, 136, 146, 143, 152, 147], 1),
      ...legs([147, 141, 135], 3),
    ];
    const result = new MarketStructureDetector(config).detect({
      series: seriesOf(rows),
      timeframe: 'M5',
    });
    expect(result.legStartIndex).toBe(result.external.protected?.index);
    expect(result.internal.swings.every((s) => s.index >= result.legStartIndex)).toBe(true);
    expect(result.internal.swings.length).toBeGreaterThan(
      result.external.swings.filter((s) => s.index >= result.legStartIndex).length,
    );
    expect(
      result.internal.events.filter((e) => e.type === 'BOS' && e.direction === 'up').length,
    ).toBeGreaterThanOrEqual(2);
    expect(result.atr).toHaveLength(rows.length);
  });
});
