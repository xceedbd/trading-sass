import { describe, expect, it } from 'vitest';
import { EntitlementPolicy, type CurrentSubscription } from '../entitlement-policy.js';

const T0 = new Date('2026-12-01T00:00:00Z').getTime();
const sub = (
  status: CurrentSubscription['status'],
  maxSymbols = 2,
  allowedStyles: unknown = ['DAY', 'SWING'],
): CurrentSubscription => ({
  status,
  plan: { code: 'STARTER', name: 'Starter', maxSymbols, allowedStyles },
});
const pick = (symbolId: string, minute: number, styles: unknown = ['DAY']) => ({
  symbolId,
  styles,
  createdAt: new Date(T0 + minute * 60_000),
});

describe('EntitlementPolicy.evaluate', () => {
  it('entitles every chosen symbol within the limit, for the plan styles only', () => {
    const e = EntitlementPolicy.evaluate(sub('ACTIVE'), [
      pick('b', 2, ['DAY', 'SCALP']),
      pick('a', 1),
    ]);
    expect(e).toEqual({
      active: true,
      plan: { code: 'STARTER', name: 'Starter', maxSymbols: 2, allowedStyles: ['DAY', 'SWING'] },
      overLimit: false,
      symbols: [
        { symbolId: 'a', styles: ['DAY'], activeStyles: ['DAY'], entitled: true },
        { symbolId: 'b', styles: ['DAY', 'SCALP'], activeStyles: ['DAY'], entitled: true },
      ],
    });
  });

  it('after a downgrade only the oldest maxSymbols stay entitled', () => {
    const e = EntitlementPolicy.evaluate(sub('ACTIVE', 1), [pick('late', 5), pick('early', 1)]);
    expect(e.overLimit).toBe(true);
    expect(e.symbols.map((s) => [s.symbolId, s.entitled])).toEqual([
      ['early', true],
      ['late', false],
    ]);
  });

  it('GRACE and TRIAL keep signals; expired, pending or no subscription get none', () => {
    for (const status of ['GRACE', 'TRIAL'] as const) {
      expect(EntitlementPolicy.evaluate(sub(status), [pick('a', 1)]).symbols[0]?.entitled).toBe(
        true,
      );
    }
    for (const status of ['EXPIRED', 'PENDING_PAYMENT'] as const) {
      const e = EntitlementPolicy.evaluate(sub(status), [pick('a', 1)]);
      expect(e.active).toBe(false);
      expect(e.symbols[0]).toMatchObject({ entitled: false, activeStyles: [] });
    }
    expect(EntitlementPolicy.evaluate(null, [pick('a', 1)])).toMatchObject({
      active: false,
      plan: null,
      overLimit: false,
    });
  });

  it('ignores malformed stored styles', () => {
    const e = EntitlementPolicy.evaluate(sub('ACTIVE', 5, 'oops'), [pick('a', 1, ['DAY', 'X'])]);
    expect(e.plan?.allowedStyles).toEqual([]);
    expect(e.symbols[0]).toMatchObject({ styles: [], activeStyles: [] });
  });
});

describe('EntitlementPolicy.check', () => {
  const plan = EntitlementPolicy.limits(sub('ACTIVE'));
  const known = new Set(['a', 'b', 'c']);

  it('accepts a selection within the limit and plan styles', () => {
    expect(
      EntitlementPolicy.check(plan, true, [{ symbolId: 'a', styles: ['DAY'] }], known),
    ).toEqual([]);
  });

  it('cannot exceed the plan limit', () => {
    const three = ['a', 'b', 'c'].map((symbolId) => ({ symbolId, styles: ['DAY' as const] }));
    expect(EntitlementPolicy.check(plan, true, three, known)).toEqual([
      { symbolId: null, reason: 'LIMIT' },
    ]);
  });

  it('rejects styles outside the plan and unknown or inactive symbols', () => {
    expect(
      EntitlementPolicy.check(
        plan,
        true,
        [
          { symbolId: 'a', styles: ['SCALP'] },
          { symbolId: 'zz', styles: ['DAY'] },
        ],
        known,
      ),
    ).toEqual([
      { symbolId: 'a', reason: 'STYLE_NOT_IN_PLAN' },
      { symbolId: 'zz', reason: 'UNKNOWN_SYMBOL' },
    ]);
  });

  it('needs a subscription that receives signals', () => {
    expect(EntitlementPolicy.check(null, false, [], known)).toEqual([
      { symbolId: null, reason: 'NO_SUBSCRIPTION' },
    ]);
    expect(EntitlementPolicy.check(plan, false, [], known)[0]?.reason).toBe('NO_SUBSCRIPTION');
  });
});
