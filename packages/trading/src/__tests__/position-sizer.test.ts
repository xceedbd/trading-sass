import { describe, expect, it } from 'vitest';
import { PositionSizer, type SizingInput } from '../position-sizer.js';
import { TradingDay } from '../trading-day.js';

const fx = (over: Partial<SizingInput> = {}): SizingInput => ({
  balance: '10000',
  riskPercent: '1',
  entry: '1.08500',
  stopLoss: '1.08300',
  contractSize: '100000',
  quoteToAccountRate: '1',
  lot: { minLot: '0.01', maxLot: '100', lotStep: '0.01' },
  ...over,
});

describe('PositionSizer', () => {
  it('sizes EURUSD: $100 risk over 20 pips is 0.50 lots', () => {
    expect(PositionSizer.size(fx())).toEqual({
      ok: true,
      lot: '0.50',
      riskAmount: '100.00',
      riskPercent: '1.00',
      capped: false,
    });
  });

  it('rounds down to the lot step, so the real risk is never above the setting', () => {
    // $100 / (0.00030 × 100000) = 3.333… lots → 3.33
    const result = PositionSizer.size(fx({ stopLoss: '1.08470' }));
    expect(result).toMatchObject({
      ok: true,
      lot: '3.33',
      riskAmount: '99.90',
      riskPercent: '0.99',
    });
    const coarse = PositionSizer.size(
      fx({ stopLoss: '1.08470', lot: { minLot: '0.1', maxLot: '50', lotStep: '0.1' } }),
    );
    expect(coarse).toMatchObject({ ok: true, lot: '3.3' });
  });

  it('sizes gold with a 100 oz contract and a JPY pair with a quote conversion', () => {
    // $200 / ($5.00 × 100) = 0.40 lots
    expect(
      PositionSizer.size(
        fx({ riskPercent: '2', entry: '2650.50', stopLoss: '2645.50', contractSize: '100' }),
      ),
    ).toMatchObject({ ok: true, lot: '0.40', riskAmount: '200.00' });
    // USDJPY at 150: 1 JPY = 1/150 USD; $100 / (0.300 × 100000 / 150) = 0.50 lots
    expect(
      PositionSizer.size(
        fx({
          entry: '150.300',
          stopLoss: '150.000',
          quoteToAccountRate: '0.0066666666666666666667',
        }),
      ),
    ).toMatchObject({ ok: true, lot: '0.50' });
  });

  it('refuses a size under the minimum lot instead of rounding up', () => {
    expect(PositionSizer.size(fx({ balance: '50' }))).toEqual({
      ok: false,
      reason: 'BELOW_MIN_LOT',
      minLot: '0.01',
      wantedLot: '0.0025',
    });
  });

  it('caps at the broker maximum and flags it', () => {
    expect(
      PositionSizer.size(
        fx({ balance: '10000000', lot: { minLot: '0.01', maxLot: '50', lotStep: '0.01' } }),
      ),
    ).toMatchObject({ ok: true, lot: '50.00', capped: true, riskAmount: '10000.00' });
  });

  it('rejects impossible input (stop at entry, zero balance, bad lot rules)', () => {
    for (const bad of [
      fx({ stopLoss: '1.08500' }),
      fx({ balance: '0' }),
      fx({ lot: { minLot: '1', maxLot: '0.5', lotStep: '0.01' } }),
      fx({ lot: { minLot: '0.01', maxLot: '10', lotStep: '0' } }),
    ]) {
      expect(PositionSizer.size(bad)).toMatchObject({ ok: false, reason: 'INVALID_INPUT' });
    }
  });
});

describe('TradingDay', () => {
  it('uses the broker server day and its next start', () => {
    const lateUtc = new Date('2026-12-09T23:30:00Z');
    expect(TradingDay.of(lateUtc, 0).toISOString()).toBe('2026-12-09T00:00:00.000Z');
    // GMT+2 server: 23:30 UTC is already 10 Dec there.
    expect(TradingDay.of(lateUtc, 120).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(TradingDay.nextStart(lateUtc, 120).toISOString()).toBe('2026-12-10T22:00:00.000Z');
    expect(TradingDay.nextStart(lateUtc, 0).toISOString()).toBe('2026-12-10T00:00:00.000Z');
  });
});
