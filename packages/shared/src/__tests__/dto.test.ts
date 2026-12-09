import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  acceptConsentSchema,
  connectBrokerAccountSchema,
  decimalString,
  emailSchema,
  manualTradeSchema,
  paginationQuerySchema,
  passwordSchema,
  planUpdateSchema,
  planUpsertSchema,
  registerSchema,
  riskSettingsSchema,
  userSymbolsSchema,
} from '../index.js';

const id = 'cmabc123def456ghi789jkl0';

describe('common schemas', () => {
  it('normalises email', () => {
    expect(emailSchema.parse('  Moin@Example.COM ')).toBe('moin@example.com');
    expect(emailSchema.safeParse('nope').success).toBe(false);
  });

  it('enforces password strength', () => {
    expect(passwordSchema.safeParse('short1').success).toBe(false);
    expect(passwordSchema.safeParse('onlyletters').success).toBe(false);
    expect(passwordSchema.safeParse('longenough1').success).toBe(true);
  });

  it('keeps decimals as strings and limits precision', () => {
    const lot = decimalString({ maxDecimals: 2, positive: true });
    expect(lot.parse(0.1)).toBe('0.1');
    expect(lot.parse('1.25')).toBe('1.25');
    expect(lot.safeParse('1.255').success).toBe(false);
    expect(lot.safeParse('0').success).toBe(false);
    expect(lot.safeParse('abc').success).toBe(false);
  });

  it('coerces and bounds pagination', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({
      page: 3,
      pageSize: 50,
    });
    expect(paginationQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
  });
});

describe('auth', () => {
  it('requires consents and a valid country', () => {
    const base = { email: 'a@b.co', password: 'longenough1', country: 'bd' };
    expect(registerSchema.safeParse(base).success).toBe(false);
    const consents = { acceptTerms: true, acceptRiskDisclosure: true };
    expect(registerSchema.safeParse({ ...base, ...consents }).success).toBe(false);
    const ok = registerSchema.parse({ ...base, ...consents, acceptPrivacyPolicy: true });
    expect(ok.country).toBe('BD');
  });
});

describe('consents', () => {
  it('accepts only the documents a user signs before subscribing', () => {
    expect(acceptConsentSchema.safeParse({ type: 'PRIVACY_POLICY', version: '0.1' }).success).toBe(
      true,
    );
    expect(acceptConsentSchema.safeParse({ type: 'AUTO_TRADING', version: '0.1' }).success).toBe(
      false,
    );
    expect(acceptConsentSchema.safeParse({ type: 'TERMS_OF_SERVICE', version: '' }).success).toBe(
      false,
    );
  });
});

describe('trading', () => {
  it('bounds user risk settings', () => {
    const valid = {
      riskPercent: '1',
      dailyLossLimitPct: '3',
      maxOpenTrades: 3,
      autoTradeStyles: ['DAY'],
    };
    expect(riskSettingsSchema.safeParse(valid).success).toBe(true);
    expect(riskSettingsSchema.safeParse({ ...valid, riskPercent: '25' }).success).toBe(false);
    expect(riskSettingsSchema.safeParse({ ...valid, dailyLossLimitPct: '0.1' }).success).toBe(
      false,
    );
  });

  it('rejects duplicate symbols', () => {
    const s = { symbolId: id, styles: ['DAY'] };
    expect(userSymbolsSchema.safeParse({ symbols: [s, s] }).success).toBe(false);
  });

  it('validates broker login as digits', () => {
    const base = { platform: 'MT5', server: 'Exness-MT5Trial7', password: 'x' };
    expect(connectBrokerAccountSchema.safeParse({ ...base, login: '12345678' }).success).toBe(true);
    expect(connectBrokerAccountSchema.safeParse({ ...base, login: 'abc' }).success).toBe(false);
  });

  it('checks SL/TP sides for manual trades', () => {
    const trade = {
      brokerAccountId: id,
      symbolId: id,
      direction: 'BUY',
      orderType: 'LIMIT',
      lot: '0.10',
      entry: '2650.50',
      stopLoss: '2640',
      takeProfit: '2680',
      idempotencyKey: randomUUID(),
    };
    expect(manualTradeSchema.safeParse(trade).success).toBe(true);
    const wrong = manualTradeSchema.safeParse({ ...trade, direction: 'SELL' });
    expect(wrong.success).toBe(false);
    expect(wrong.error?.issues[0]?.path).toEqual(['stopLoss']);
  });
});

describe('plans', () => {
  it('accepts an editable plan', () => {
    const plan = planUpsertSchema.parse({
      code: 'pro',
      name: 'Pro',
      priceUsd: '99.00',
      maxSymbols: 10,
      maxBrokerAccounts: 2,
      allowedStyles: ['SCALP', 'DAY', 'SWING'],
    });
    expect(plan).toMatchObject({ code: 'PRO', intervalDays: 30, trialDays: 0, isActive: true });
  });

  it('updates only the fields sent, never the code', () => {
    expect(planUpdateSchema.parse({ priceUsd: 59 })).toEqual({ priceUsd: '59' });
    expect(planUpdateSchema.safeParse({}).success).toBe(false);
    expect(planUpdateSchema.safeParse({ priceUsd: '-1' }).success).toBe(false);
    expect(planUpdateSchema.parse({ code: 'X', maxSymbols: 7 })).toEqual({ maxSymbols: 7 });
  });
});
