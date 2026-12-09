import type { ExplainResult, SignalFacts } from '@app/llm';
import { LlmError, type Logger } from '@app/core';
import type { SignalToExplain } from './explanation.repository.js';

export interface IExplanationStore {
  findToExplain(id: string): Promise<SignalToExplain | null>;
  saveExplanation(id: string, text: string, model: string): Promise<boolean>;
}

export interface ISignalExplainer {
  explain(facts: SignalFacts): Promise<ExplainResult>;
}

export type ExplanationOutcome =
  'explained' | 'already_explained' | 'missing' | 'ungrounded' | 'refused' | 'failed';

/**
 * Explains one stored signal (F-029). Generated once (SPEC FR-20): a signal
 * that already has text is skipped and the write only fills an empty column.
 * Rate limits and outages are thrown so the queue retries with backoff;
 * refusals, ungrounded text and bad requests are final (the signal keeps no
 * explanation and is still published).
 */
export class ExplanationService {
  constructor(
    private readonly logger: Logger,
    private readonly store: IExplanationStore,
    private readonly explainer: ISignalExplainer,
  ) {}

  async explain(signalId: string): Promise<ExplanationOutcome> {
    const signal = await this.store.findToExplain(signalId);
    if (!signal) return 'missing';
    if (signal.explanation !== null) return 'already_explained';

    let result: ExplainResult;
    try {
      result = await this.explainer.explain(ExplanationService.facts(signal));
    } catch (error) {
      if (error instanceof LlmError && !error.retryable) {
        this.logger.warn({ signalId, kind: error.kind }, 'signal explanation not generated');
        return error.kind === 'refusal' ? 'refused' : 'failed';
      }
      throw error;
    }
    if (!result.ok) {
      this.logger.warn(
        { signalId, strays: result.strays, attempts: result.attempts },
        'explanation dropped: numbers not in the signal',
      );
      return 'ungrounded';
    }
    const saved = await this.store.saveExplanation(signalId, result.text, result.model);
    return saved ? 'explained' : 'already_explained';
  }

  static facts(s: SignalToExplain): SignalFacts {
    return {
      symbol: s.symbol.name,
      style: s.style,
      direction: s.direction,
      entryLow: s.entryLow.toFixed(),
      entryHigh: s.entryHigh.toFixed(),
      entry: s.entry.toFixed(),
      stopLoss: s.stopLoss.toFixed(),
      takeProfit1: s.takeProfit1.toFixed(),
      takeProfitFinal: s.takeProfitFinal.toFixed(),
      riskReward: s.riskReward.toFixed(2),
      score: s.score,
      confluenceCount: s.confluenceCount,
      confluences: s.confluences,
      timeframes: s.timeframes,
      snapshot: s.analysisSnapshot,
    };
  }
}
