import { describe, expect, it } from 'vitest';
import { PriceGuard } from '../price-guard.js';

const facts = {
  symbol: 'XAUUSD',
  entry: '2650.50',
  stopLoss: '2641.2',
  takeProfit1: '2669.1',
  takeProfitFinal: '2700',
  riskReward: '5.35',
  score: 80,
  snapshot: { poi: { top: '2655.0', bottom: '2648.75' } },
};

describe('PriceGuard', () => {
  const guard = new PriceGuard(facts);

  it('accepts numbers from the facts however they are written', () => {
    expect(guard.strays('Buy at 2650.5 with a stop at 2,641.20, target 2700.00 (5.35R).')).toEqual(
      [],
    );
    expect(guard.strays('Zone 2648.75 to 2655 on H4, trigger on M15 and 4H.')).toEqual([]);
  });

  it('accepts the fixed rule numbers (1:2 partial, 1:3 minimum, 50%)', () => {
    expect(guard.strays('Close 50% at 1:2, minimum 1:3, at least 3 confluences.')).toEqual([]);
  });

  it('flags any number that is not in the facts', () => {
    expect(guard.strays('Entry 2650.50, but price may reach 2710 or 2711.5.')).toEqual([
      '2710',
      '2711.5',
    ]);
    expect(guard.strays('Risk about 93 pips.')).toEqual(['93']);
  });

  it('still checks long numbers glued to letters', () => {
    expect(guard.strays('Target 2712.0pips away')).toEqual(['2712.0']);
    expect(guard.strays('5.35R and 6.1R')).toEqual(['6.1']);
  });

  it('normalises number spellings', () => {
    expect(PriceGuard.canonical('1,234.5000')).toBe('1234.5');
    expect(PriceGuard.canonical('007')).toBe('7');
    expect(PriceGuard.canonical('0.0850')).toBe('0.085');
    expect(PriceGuard.canonical('-1.10')).toBe('1.1');
  });
});
