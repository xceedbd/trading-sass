import { describe, expect, it } from 'vitest';
import { EngineConfig } from '../config/engine-config.js';
import { EngineError } from '../core/errors.js';
import { RiskRewardCalculator } from '../pipeline/risk-reward-calculator.js';

describe('EngineConfig', () => {
  it('defaults: owner rules, version 1, expiry per style', () => {
    const config = EngineConfig.defaults('DAY');
    expect(config.version).toBe(1);
    expect(config.signal).toMatchObject({
      entryMode: 'edge',
      slBufferAtr: 0.1,
      minConfluences: 3,
      minRiskReward: 3,
      maxSpreadPoints: null,
    });
    expect(config.tp1R).toBe(2);
    expect(config.expiryMinutes).toBe(720);
    expect(EngineConfig.defaults('SCALP').expiryMinutes).toBe(120);
    expect(EngineConfig.defaults('SWING').expiryMinutes).toBe(7200);
    expect(config.structure.params.atrPeriod).toBe(14);
  });

  it('passes nested params to each detector config', () => {
    const config = EngineConfig.parse({
      style: 'SCALP',
      version: 3,
      params: { structure: { atrPeriod: 7 }, zone: { maxTests: 0 }, signal: { minRiskReward: 4 } },
    });
    expect(config.version).toBe(3);
    expect(config.structure.params.atrPeriod).toBe(7);
    expect(config.zone.params.maxTests).toBe(0);
    expect(config.signal.minRiskReward).toBe(4);
  });

  it.each([[{ minConfluences: 2 }], [{ minRiskReward: 2.9 }], [{ entryMode: 'market' }]])(
    'owner rules can only get stricter: rejects %j',
    (signal) => {
      expect(() => EngineConfig.parse({ style: 'DAY', params: { signal } })).toThrow(EngineError);
    },
  );

  it('rejects an unknown style and invalid detector params', () => {
    expect(() => EngineConfig.parse({ style: 'HODL' })).toThrow(/Invalid engine config/);
    expect(() => EngineConfig.parse({ style: 'DAY', params: { zone: { maxTests: -1 } } })).toThrow(
      /Invalid zone params/,
    );
  });
});

describe('RiskRewardCalculator', () => {
  const rr = new RiskRewardCalculator(3);

  it('BUY: risk, reward, TP1 at 1:2 and a floored ratio', () => {
    expect(
      rr.calculate({ direction: 'BUY', entry: 1000, stopLoss: 970, takeProfit: 1100 }),
    ).toEqual({
      risk: 30,
      reward: 100,
      takeProfit1: 1060,
      ratio: '3.33',
      meetsMinimum: true,
    });
  });

  it('SELL mirrors BUY', () => {
    expect(
      rr.calculate({ direction: 'SELL', entry: 1000, stopLoss: 1030, takeProfit: 900 }),
    ).toEqual({
      risk: 30,
      reward: 100,
      takeProfit1: 940,
      ratio: '3.33',
      meetsMinimum: true,
    });
  });

  it('exactly 1:3 passes, one point less fails', () => {
    expect(
      rr.calculate({ direction: 'BUY', entry: 100, stopLoss: 90, takeProfit: 130 }),
    ).toMatchObject({
      ratio: '3.00',
      meetsMinimum: true,
    });
    expect(
      rr.calculate({ direction: 'BUY', entry: 100, stopLoss: 90, takeProfit: 129 }),
    ).toMatchObject({
      ratio: '2.90',
      meetsMinimum: false,
    });
  });

  it('fractional minimum compares exactly', () => {
    const strict = new RiskRewardCalculator(3.5);
    expect(
      strict.calculate({ direction: 'BUY', entry: 0, stopLoss: -2, takeProfit: 7 }).meetsMinimum,
    ).toBe(true);
    expect(
      strict.calculate({ direction: 'BUY', entry: 0, stopLoss: -2, takeProfit: 6 }).meetsMinimum,
    ).toBe(false);
  });

  it('a stop on the wrong side is never valid', () => {
    expect(
      rr.calculate({ direction: 'BUY', entry: 100, stopLoss: 100, takeProfit: 200 }),
    ).toMatchObject({
      risk: 0,
      ratio: '0.00',
      meetsMinimum: false,
    });
  });
});

describe('EngineConfig.toParams', () => {
  it('gives every resolved parameter and round-trips to the same config', () => {
    const config = EngineConfig.parse({
      style: 'SCALP',
      params: { signal: { minConfluences: 4 }, structure: { atrPeriod: 21 } },
    });
    const params = config.toParams();
    expect(params.signal.minConfluences).toBe(4);
    expect(params.signal.minRiskReward).toBe(3);
    expect(params.structure.atrPeriod).toBe(21);
    expect(Object.keys(params).sort()).toEqual([
      'liquidity',
      'range',
      'signal',
      'structure',
      'zone',
    ]);
    const again = EngineConfig.parse({
      style: 'SCALP',
      params: JSON.parse(JSON.stringify(params)),
    });
    expect(again.toParams()).toEqual(params);
  });
});
