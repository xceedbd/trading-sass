import type { ILlmClient } from '@app/core';
import { PriceGuard } from './price-guard.js';

/** What the explanation may talk about: the stored signal, decimals as strings. */
export interface SignalFacts {
  symbol: string;
  style: string;
  direction: string;
  entryLow: string;
  entryHigh: string;
  entry: string;
  stopLoss: string;
  takeProfit1: string;
  takeProfitFinal: string;
  riskReward: string;
  score: number;
  confluenceCount: number;
  confluences: unknown;
  timeframes: unknown;
  /** Detector outputs the signal was built from (`Signal.analysisSnapshot`). */
  snapshot: unknown;
}

export type ExplainResult =
  | { ok: true; text: string; model: string; attempts: number }
  | { ok: false; reason: 'ungrounded'; strays: string[]; attempts: number };

export interface SignalExplainerOptions {
  /** Model calls per signal; a retry tells the model which numbers were not allowed. */
  maxAttempts?: number;
  /** Includes the model's thinking (always on for Opus 5.5). */
  maxTokens?: number;
}

export const EXPLAINER_SYSTEM_PROMPT = `You explain trading signals to retail traders on a signals platform.
A rule-based engine (Smart Money Concepts / Wyckoff: market structure, supply and demand zones, liquidity, order flow) has already decided the trade. Your job is only to explain, in plain English, why the engine produced it.

Rules:
- Use only the facts in the signal JSON you are given. Do not add analysis, news or opinions of your own.
- Every number you write must appear in the JSON exactly as written there. Quote prices exactly; never round, convert or compute new prices, distances, pips or percentages.
- Refer to timeframes by their labels (for example H4, M15, D1).
- Say what invalidates the idea (the stop loss) and how the trade is managed: half the position is closed at the first target (1:2), the stop then moves to entry, and the rest runs to the final target.
- No guarantees, no promises of profit, no instructions to risk money. This is an explanation, not advice.
- Write 80 to 150 words of plain text: no headings, lists, markdown or emoji.`;

/**
 * Builds the explanation of one signal (F-029) and checks it with
 * `PriceGuard`: text with a number that is not in the signal is never
 * returned. One retry names the stray numbers; after that the signal simply
 * has no explanation. `LlmError` from the client propagates (the queue retries
 * the retryable ones).
 */
export class SignalExplainer {
  private readonly maxAttempts: number;
  private readonly maxTokens: number;

  constructor(
    private readonly llm: ILlmClient,
    options: SignalExplainerOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 2;
    this.maxTokens = options.maxTokens ?? 4_000;
  }

  async explain(facts: SignalFacts): Promise<ExplainResult> {
    const guard = new PriceGuard(facts);
    const json = JSON.stringify(facts, null, 2);
    let strays: string[] = [];
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      const response = await this.llm.complete({
        system: EXPLAINER_SYSTEM_PROMPT,
        prompt: SignalExplainer.prompt(json, strays),
        maxTokens: this.maxTokens,
      });
      strays = guard.strays(response.text);
      if (strays.length === 0) {
        return { ok: true, text: response.text, model: response.model, attempts: attempt };
      }
    }
    return { ok: false, reason: 'ungrounded', strays, attempts: this.maxAttempts };
  }

  static prompt(json: string, strays: readonly string[]): string {
    const base = `Explain this signal to a trader.\n\n<signal>\n${json}\n</signal>`;
    if (strays.length === 0) return base;
    return `${base}\n\nYour previous answer used numbers that are not in the signal JSON: ${strays.join(', ')}. Write it again using only numbers that appear in the JSON.`;
  }
}
