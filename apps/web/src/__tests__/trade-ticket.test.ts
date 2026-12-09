import type { BrokerAccountDto, TradePreviewDto } from '@app/shared';
import { describe, expect, it } from 'vitest';
import { ApiClientError } from '@/lib/api/api-client';
import { keepKeyAfter, lotHint, ticketDefaults, tradableAccounts } from '@/lib/trades/trade-ticket';

const account = (over: Partial<BrokerAccountDto>): BrokerAccountDto => ({
  id: 'a',
  label: null,
  platform: 'MT5',
  server: 'S',
  login: '1',
  brokerName: null,
  accessType: 'TRADING',
  isDemo: true,
  status: 'CONNECTED',
  currency: 'USD',
  leverage: 100,
  balance: '1000',
  equity: '1000',
  autoTradeEnabled: false,
  lastError: null,
  lastSyncedAt: null,
  createdAt: '',
  ...over,
});

const preview = (over: Partial<TradePreviewDto> = {}): TradePreviewDto => ({
  signalId: 's',
  brokerAccountId: 'a',
  symbolId: 'y',
  symbol: 'EURUSD',
  brokerSymbol: 'EURUSDm',
  digits: 5,
  style: 'DAY',
  direction: 'SELL',
  orderType: 'MARKET',
  entry: '1.08',
  stopLoss: '1.081',
  takeProfit: '1.077',
  takeProfit1: '1.078',
  lot: '0.10',
  lotUnavailable: null,
  riskPercent: '1.00',
  riskAmount: '10.00',
  balance: '1000',
  currency: 'USD',
  lotRules: { minLot: '0.01', maxLot: '100', lotStep: '0.01' },
  price: { bid: '1.08', ask: '1.0801' },
  ...over,
});

describe('trade ticket helpers', () => {
  it('offers only connected accounts with trading access', () => {
    const list = [
      account({ id: 'ok' }),
      account({ id: 'ro', accessType: 'READONLY' }),
      account({ id: 'off', status: 'DISCONNECTED' }),
    ];
    expect(tradableAccounts(list).map((a) => a.id)).toEqual(['ok']);
  });

  it('fills the form from the preview, leaving the lot empty when none is suggested', () => {
    expect(ticketDefaults(preview(), 'key')).toMatchObject({ lot: '0.10', idempotencyKey: 'key' });
    expect(ticketDefaults(preview({ lot: null, lotUnavailable: 'NO_RATE' }), 'k').lot).toBe('');
    expect(lotHint(preview())).toBe('1.00% risk ≈ 10.00 USD with this lot');
    expect(lotHint(preview({ lot: null, lotUnavailable: 'BELOW_MIN_LOT' }))).toContain(
      'minimum lot',
    );
  });

  it('keeps the request id only when the outcome is unknown', () => {
    expect(keepKeyAfter(new ApiClientError(502, 'TRADE_UNCONFIRMED', 'x'))).toBe(true);
    expect(keepKeyAfter(new ApiClientError(0, 'NETWORK_ERROR', 'x'))).toBe(true);
    expect(keepKeyAfter(new ApiClientError(422, 'BROKER_TRADE_REJECTED', 'x'))).toBe(false);
    expect(keepKeyAfter(new Error('x'))).toBe(false);
  });
});
