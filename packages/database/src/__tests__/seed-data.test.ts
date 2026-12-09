import { describe, expect, it } from 'vitest';
import { APP_SETTINGS, ENGINE_CONFIGS, PLANS, SYMBOLS } from '../seed/seed-data.js';

describe('seed data', () => {
  it('has the three owner-confirmed plans', () => {
    expect(PLANS.map((p) => [p.priceUsd, p.maxSymbols])).toEqual([
      ['49.00', 5],
      ['99.00', 10],
      ['199.00', 15],
    ]);
    expect(new Set(PLANS.map((p) => p.code)).size).toBe(3);
  });

  it('has enough unique symbols for the largest plan', () => {
    const names = SYMBOLS.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(Math.max(...PLANS.map((p) => p.maxSymbols)));
  });

  it('encodes the owner signal and trade-management rules in every engine config', () => {
    expect(ENGINE_CONFIGS.map((c) => c.style).sort()).toEqual(['DAY', 'SCALP', 'SWING']);
    for (const { params } of ENGINE_CONFIGS) {
      expect(params).toMatchObject({
        minConfluences: 3,
        minRiskReward: 3,
        partialCloseAtR: 2,
        partialClosePct: 50,
      });
    }
  });

  it('starts with auto-trading kill switch off and US blocked', () => {
    const map = Object.fromEntries(APP_SETTINGS.map((s) => [s.key, s.value]));
    expect(map['AUTO_TRADING_KILL_SWITCH']).toBe(false);
    expect(map['BLOCKED_COUNTRIES']).toContain('US');
  });
});
