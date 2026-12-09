import { describe, expect, it } from 'vitest';
import { QuoteConverter, type QuotePrice } from '../quote-converter.js';

const prices = (table: Record<string, QuotePrice>) => {
  const asked: string[] = [];
  const converter = new QuoteConverter((symbol) => {
    asked.push(symbol);
    return Promise.resolve(table[symbol] ?? null);
  });
  return { converter, asked };
};

describe('QuoteConverter', () => {
  it('is 1 when the profit is already in the account currency', async () => {
    const { converter, asked } = prices({});
    await expect(
      converter.rate({
        profitCurrency: 'USD',
        accountCurrency: 'usd',
        symbolName: 'XAUUSD',
        brokerSymbol: 'XAUUSDm',
      }),
    ).resolves.toBe('1');
    expect(asked).toEqual([]);
  });

  it('inverts the account pair, keeping the broker suffix (JPY profit, USD account)', async () => {
    const { converter, asked } = prices({ USDJPYm: { bid: '149.990', ask: '150.010' } });
    const rate = await converter.rate({
      profitCurrency: 'JPY',
      accountCurrency: 'USD',
      symbolName: 'EURJPY',
      brokerSymbol: 'EURJPYm',
    });
    expect(asked).toEqual(['JPYUSDm', 'USDJPYm']);
    expect(rate).toBe('0.006666666667');
  });

  it('uses the direct pair when offered, guessing the quote from the name', async () => {
    const { converter } = prices({ 'GBPUSD.r': { bid: '1.2700', ask: '1.2702' } });
    await expect(
      converter.rate({
        profitCurrency: null,
        accountCurrency: 'USD',
        symbolName: 'EURGBP',
        brokerSymbol: 'EURGBP.r',
      }),
    ).resolves.toBe('1.2701');
  });

  it('gives null when no conversion pair exists or a lookup fails', async () => {
    const failing = new QuoteConverter(() => Promise.reject(new Error('not found')));
    await expect(
      failing.rate({
        profitCurrency: 'ZAR',
        accountCurrency: 'USD',
        symbolName: 'USDZAR',
        brokerSymbol: 'USDZAR',
      }),
    ).resolves.toBeNull();
    const { converter } = prices({});
    await expect(
      converter.rate({
        profitCurrency: null,
        accountCurrency: 'USD',
        symbolName: 'US30',
        brokerSymbol: 'US30',
      }),
    ).resolves.toBeNull();
  });
});
