import { describe, expect, it } from 'vitest';
import { SubscriptionLifecycle, type SubscriptionState } from '../subscription-lifecycle.js';

const policy = { renewalReminderDays: 3, graceDays: 2, defaultPayCurrency: 'usdttrc20' };
const d = (iso: string) => new Date(iso);
const active = (end: string): SubscriptionState => ({
  status: 'ACTIVE',
  currentPeriodStart: d('2026-11-01T00:00:00Z'),
  currentPeriodEnd: d(end),
  graceUntil: null,
});

describe('SubscriptionLifecycle.afterPayment', () => {
  it('starts a new period at payment time for a new or expired subscription', () => {
    const paidAt = d('2026-12-09T12:00:00Z');
    expect(SubscriptionLifecycle.afterPayment(null, 30, paidAt)).toEqual({
      status: 'ACTIVE',
      currentPeriodStart: paidAt,
      currentPeriodEnd: d('2027-01-08T12:00:00Z'),
      graceUntil: null,
    });
    const expired = { ...active('2026-12-01T00:00:00Z'), status: 'EXPIRED' as const };
    expect(SubscriptionLifecycle.afterPayment(expired, 30, paidAt).currentPeriodEnd).toEqual(
      d('2027-01-08T12:00:00Z'),
    );
  });

  it('extends from the current end while ACTIVE or in GRACE (no gap, no free days)', () => {
    const early = SubscriptionLifecycle.afterPayment(
      active('2026-12-10T00:00:00Z'),
      30,
      d('2026-12-08T00:00:00Z'),
    );
    expect(early.currentPeriodEnd).toEqual(d('2027-01-09T00:00:00Z'));
    const grace = {
      ...active('2026-12-10T00:00:00Z'),
      status: 'GRACE' as const,
      graceUntil: d('2026-12-12T00:00:00Z'),
    };
    const late = SubscriptionLifecycle.afterPayment(grace, 30, d('2026-12-11T00:00:00Z'));
    expect(late).toMatchObject({ status: 'ACTIVE', graceUntil: null });
    expect(late.currentPeriodEnd).toEqual(d('2027-01-09T00:00:00Z'));
  });
});

describe('SubscriptionLifecycle.due', () => {
  const sub = active('2026-12-10T00:00:00Z');

  it('does nothing before the end', () => {
    expect(SubscriptionLifecycle.due(sub, d('2026-12-09T23:59:59Z'), policy)).toBeNull();
  });

  it('moves to GRACE at the end, with graceUntil = end + graceDays', () => {
    expect(SubscriptionLifecycle.due(sub, d('2026-12-10T00:00:00Z'), policy)).toMatchObject({
      status: 'GRACE',
      graceUntil: d('2026-12-12T00:00:00Z'),
    });
  });

  it('expires after grace, also straight from ACTIVE if the job was late', () => {
    const grace = { ...sub, status: 'GRACE' as const, graceUntil: d('2026-12-12T00:00:00Z') };
    expect(SubscriptionLifecycle.due(grace, d('2026-12-11T00:00:00Z'), policy)).toBeNull();
    expect(SubscriptionLifecycle.due(grace, d('2026-12-12T00:00:00Z'), policy)?.status).toBe(
      'EXPIRED',
    );
    expect(SubscriptionLifecycle.due(sub, d('2026-12-20T00:00:00Z'), policy)?.status).toBe(
      'EXPIRED',
    );
  });
});

describe('SubscriptionLifecycle.renewalDue / entitlements', () => {
  it('asks for renewal from renewalReminderDays before the end', () => {
    const sub = active('2026-12-10T00:00:00Z');
    expect(SubscriptionLifecycle.renewalDue(sub, d('2026-12-06T23:00:00Z'), policy)).toBe(false);
    expect(SubscriptionLifecycle.renewalDue(sub, d('2026-12-07T00:00:00Z'), policy)).toBe(true);
    expect(
      SubscriptionLifecycle.renewalDue({ ...sub, status: 'EXPIRED' }, d('2026-12-08'), policy),
    ).toBe(false);
  });

  it('grace keeps signals but turns auto-trading off', () => {
    expect(SubscriptionLifecycle.entitlements('ACTIVE')).toEqual({
      signals: true,
      autoTrading: true,
    });
    expect(SubscriptionLifecycle.entitlements('GRACE')).toEqual({
      signals: true,
      autoTrading: false,
    });
    expect(SubscriptionLifecycle.entitlements('EXPIRED')).toEqual({
      signals: false,
      autoTrading: false,
    });
  });
});
