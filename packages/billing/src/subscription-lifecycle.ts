/** Billing knobs from the `BILLING` app setting. */
export interface BillingPolicy {
  /** Send the renewal invoice this many days before the period ends. */
  renewalReminderDays: number;
  /** Days after the period ends with signals only (auto-trading off). */
  graceDays: number;
  defaultPayCurrency: string;
}

export type SubscriptionPhase =
  'TRIAL' | 'PENDING_PAYMENT' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'CANCELLED';

export interface SubscriptionState {
  status: SubscriptionPhase;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceUntil: Date | null;
}

const DAY_MS = 86_400_000;

/**
 * Pure rules of the subscription state machine (no I/O, no clock):
 * PENDING_PAYMENT → ACTIVE (paid) → GRACE (period over) → EXPIRED (grace over).
 * A payment during ACTIVE or GRACE extends from the current end, so periods
 * stay back to back; after expiry the new period starts when paid.
 */
export class SubscriptionLifecycle {
  static addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * DAY_MS);
  }

  /** New period after a paid invoice of `periodDays`. */
  static afterPayment(
    current: SubscriptionState | null,
    periodDays: number,
    paidAt: Date,
  ): SubscriptionState {
    const continues =
      current !== null &&
      (current.status === 'ACTIVE' || current.status === 'GRACE') &&
      current.currentPeriodEnd !== null;
    const start = continues ? (current.currentPeriodEnd as Date) : paidAt;
    return {
      status: 'ACTIVE',
      currentPeriodStart: continues ? (current.currentPeriodStart ?? start) : start,
      currentPeriodEnd: SubscriptionLifecycle.addDays(start, periodDays),
      graceUntil: null,
    };
  }

  /** Time-based transition due at `now`, or null when nothing changes. */
  static due(state: SubscriptionState, now: Date, policy: BillingPolicy): SubscriptionState | null {
    if (
      state.status === 'ACTIVE' &&
      state.currentPeriodEnd !== null &&
      state.currentPeriodEnd <= now
    ) {
      const graceUntil = SubscriptionLifecycle.addDays(state.currentPeriodEnd, policy.graceDays);
      return graceUntil <= now
        ? { ...state, status: 'EXPIRED', graceUntil }
        : { ...state, status: 'GRACE', graceUntil };
    }
    if (state.status === 'GRACE' && state.graceUntil !== null && state.graceUntil <= now) {
      return { ...state, status: 'EXPIRED' };
    }
    return null;
  }

  /** Whether a renewal invoice should exist by now. */
  static renewalDue(state: SubscriptionState, now: Date, policy: BillingPolicy): boolean {
    if (state.status !== 'ACTIVE' && state.status !== 'GRACE') return false;
    if (state.currentPeriodEnd === null) return false;
    const remindAt = SubscriptionLifecycle.addDays(
      state.currentPeriodEnd,
      -policy.renewalReminderDays,
    );
    return remindAt <= now;
  }

  /** Signals are shown while ACTIVE, TRIAL or GRACE; auto-trading only while ACTIVE or TRIAL. */
  static entitlements(status: SubscriptionPhase): { signals: boolean; autoTrading: boolean } {
    return {
      signals: status === 'ACTIVE' || status === 'TRIAL' || status === 'GRACE',
      autoTrading: status === 'ACTIVE' || status === 'TRIAL',
    };
  }
}
