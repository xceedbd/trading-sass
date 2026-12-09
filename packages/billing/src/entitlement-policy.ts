import { TradingStyle, type SubscriptionStatus } from '@app/database';
import { z } from 'zod';

/** Subscription states that receive signals (GRACE keeps service while a renewal is paid). */
export const ENTITLED_STATUSES: readonly SubscriptionStatus[] = ['TRIAL', 'ACTIVE', 'GRACE'];

/** States that may auto-trade: GRACE keeps signals but stops auto trading (SPEC FR-9). */
export const AUTO_TRADING_STATUSES: readonly SubscriptionStatus[] = ['TRIAL', 'ACTIVE'];

const stylesSchema = z.array(z.enum(TradingStyle));

export interface PlanLimits {
  code: string;
  name: string;
  maxSymbols: number;
  allowedStyles: TradingStyle[];
}

export interface CurrentSubscription {
  status: SubscriptionStatus;
  plan: { code: string; name: string; maxSymbols: number; allowedStyles: unknown };
}

/** One stored `user_symbols` row. */
export interface SymbolSelection {
  symbolId: string;
  styles: unknown;
  createdAt: Date;
}

export interface EntitledSymbol {
  symbolId: string;
  /** Styles the user chose. */
  styles: TradingStyle[];
  /** Chosen styles the plan includes (signals are sent for these only). */
  activeStyles: TradingStyle[];
  /** Within the plan's symbol limit (oldest choices first). */
  entitled: boolean;
}

export interface Entitlement {
  /** The subscription is in a state that receives signals. */
  active: boolean;
  plan: PlanLimits | null;
  symbols: EntitledSymbol[];
  /**
   * More symbols chosen than the plan allows (after a downgrade): only the
   * oldest `maxSymbols` stay entitled until the user picks which to keep.
   */
  overLimit: boolean;
}

/** A requested selection that breaks the plan's rules. */
export interface SelectionIssue {
  symbolId: string | null;
  reason: 'NO_SUBSCRIPTION' | 'LIMIT' | 'STYLE_NOT_IN_PLAN' | 'UNKNOWN_SYMBOL';
}

/**
 * Who gets what (F-030, FR-16 / FR-9): pure rules over the current
 * subscription, its plan and the user's chosen symbols.
 */
export class EntitlementPolicy {
  static styles(value: unknown): TradingStyle[] {
    const parsed = stylesSchema.safeParse(value);
    return parsed.success ? [...new Set(parsed.data)] : [];
  }

  static limits(subscription: CurrentSubscription | null): PlanLimits | null {
    if (!subscription) return null;
    const { code, name, maxSymbols, allowedStyles } = subscription.plan;
    return { code, name, maxSymbols, allowedStyles: EntitlementPolicy.styles(allowedStyles) };
  }

  static evaluate(
    subscription: CurrentSubscription | null,
    selections: readonly SymbolSelection[],
  ): Entitlement {
    const plan = EntitlementPolicy.limits(subscription);
    const active = subscription !== null && ENTITLED_STATUSES.includes(subscription.status);
    const ordered = [...selections].sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() || a.symbolId.localeCompare(b.symbolId),
    );
    const max = plan?.maxSymbols ?? 0;
    const symbols = ordered.map((s, index): EntitledSymbol => {
      const styles = EntitlementPolicy.styles(s.styles);
      const entitled = active && index < max;
      return {
        symbolId: s.symbolId,
        styles,
        activeStyles: entitled ? styles.filter((st) => plan?.allowedStyles.includes(st)) : [],
        entitled,
      };
    });
    return { active, plan, symbols, overLimit: plan !== null && ordered.length > max };
  }

  /** Checks a full replacement selection against the plan; empty = allowed. */
  static check(
    plan: PlanLimits | null,
    active: boolean,
    requested: readonly { symbolId: string; styles: readonly TradingStyle[] }[],
    knownSymbolIds: ReadonlySet<string>,
  ): SelectionIssue[] {
    if (!plan || !active) return [{ symbolId: null, reason: 'NO_SUBSCRIPTION' }];
    const issues: SelectionIssue[] = [];
    if (requested.length > plan.maxSymbols) issues.push({ symbolId: null, reason: 'LIMIT' });
    for (const item of requested) {
      if (!knownSymbolIds.has(item.symbolId)) {
        issues.push({ symbolId: item.symbolId, reason: 'UNKNOWN_SYMBOL' });
      } else if (item.styles.some((st) => !plan.allowedStyles.includes(st))) {
        issues.push({ symbolId: item.symbolId, reason: 'STYLE_NOT_IN_PLAN' });
      }
    }
    return issues;
  }
}
