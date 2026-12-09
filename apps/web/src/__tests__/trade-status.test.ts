import { describe, expect, it } from 'vitest';
import { isLive, netResult, tradeStatus } from '@/lib/trades/trade-status';

describe('trade status helpers', () => {
  it('labels each status for customers', () => {
    expect(tradeStatus({ status: 'PARTIALLY_CLOSED' })).toEqual({
      label: 'Half closed at 1:2',
      tone: 'success',
    });
    expect(tradeStatus({ status: 'FAILED' }).tone).toBe('danger');
    expect(isLive({ status: 'PENDING' })).toBe(true);
    expect(isLive({ status: 'CLOSED' })).toBe(false);
  });

  it('adds profit, commission and swap exactly', () => {
    expect(netResult({ profit: '-34.00', commission: '-1.00', swap: '0.00' })).toBe('-35.00');
    expect(netResult({ profit: '0.1', commission: '0.2', swap: null })).toBe('0.30');
    expect(netResult({ profit: '149.5', commission: '-0.70', swap: '-0.05' })).toBe('148.75');
    expect(netResult({ profit: '0.30', commission: '-0.50', swap: null })).toBe('-0.20');
    expect(netResult({ profit: null, commission: null, swap: null })).toBeNull();
  });
});
