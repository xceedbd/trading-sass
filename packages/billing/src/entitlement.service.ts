import { AppError, PaymentRequiredError } from '@app/core';
import type { TradingStyle } from '@app/database';
import { EntitlementPolicy, type Entitlement, type SelectionIssue } from './entitlement-policy.js';
import type { ChosenSymbol, UserSymbolRepository } from './user-symbol.repository.js';

/** The requested symbol selection breaks the plan (422; details list each issue). */
export class SymbolSelectionError extends AppError {
  constructor(readonly issues: SelectionIssue[]) {
    const limit = issues.some((i) => i.reason === 'LIMIT');
    super(
      limit
        ? 'Your plan does not allow that many symbols'
        : 'Some symbols or styles are not available on your plan',
      422,
      { code: limit ? 'SYMBOL_LIMIT' : 'SYMBOL_SELECTION_INVALID', details: { issues } },
    );
  }
}

/**
 * Symbol entitlement (F-030), shared by the API (selection) and the worker
 * (signal fan-out, F-032). A selection beyond the plan limit (after a
 * downgrade) is kept, but only the oldest `maxSymbols` symbols get signals
 * until the user saves a selection that fits.
 */
export class EntitlementService {
  constructor(private readonly repo: UserSymbolRepository) {}

  async forUser(userId: string): Promise<Entitlement> {
    const [subscription, selections] = await Promise.all([
      this.repo.currentSubscription(userId),
      this.repo.forUser(userId),
    ]);
    return EntitlementPolicy.evaluate(subscription, selections);
  }

  /** Replaces the whole selection; throws 402 without a subscription, 422 when it breaks the plan. */
  async replaceSelection(userId: string, chosen: readonly ChosenSymbol[]): Promise<Entitlement> {
    const subscription = await this.repo.currentSubscription(userId);
    const current = EntitlementPolicy.evaluate(subscription, []);
    const known = await this.repo.activeSymbolIds(chosen.map((c) => c.symbolId));
    const issues = EntitlementPolicy.check(current.plan, current.active, chosen, known);
    if (issues.some((i) => i.reason === 'NO_SUBSCRIPTION')) {
      throw new PaymentRequiredError('An active subscription is required to choose symbols');
    }
    if (issues.length > 0) throw new SymbolSelectionError(issues);
    await this.repo.replace(userId, chosen);
    return this.forUser(userId);
  }

  async isEntitled(userId: string, symbolId: string, style: TradingStyle): Promise<boolean> {
    const entitlement = await this.forUser(userId);
    return entitlement.symbols.some(
      (s) => s.symbolId === symbolId && s.activeStyles.includes(style),
    );
  }

  /** Users who should receive a signal for this symbol and style (F-032 fan-out). */
  async entitledUsers(symbolId: string, style: TradingStyle): Promise<string[]> {
    const candidates = await this.repo.selectionsOf(symbolId);
    const selections = await this.repo.forUsers(candidates.map((c) => c.userId));
    const out: string[] = [];
    for (const candidate of candidates) {
      const own = selections.filter((s) => s.userId === candidate.userId);
      const entitlement = EntitlementPolicy.evaluate(candidate.user.subscriptions[0] ?? null, own);
      const entry = entitlement.symbols.find((s) => s.symbolId === symbolId);
      if (entry?.activeStyles.includes(style)) out.push(candidate.userId);
    }
    return out.sort();
  }
}
