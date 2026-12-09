import { LlmError } from '@app/core';
import { describe, expect, it } from 'vitest';
import { EXPLAINER_SYSTEM_PROMPT, SignalExplainer, type SignalFacts } from '../signal-explainer.js';
import { FakeLlm } from './fake-llm.js';

const facts: SignalFacts = {
  symbol: 'EURUSD',
  style: 'DAY',
  direction: 'BUY',
  entryLow: '1.0842',
  entryHigh: '1.0851',
  entry: '1.0851',
  stopLoss: '1.0829',
  takeProfit1: '1.0895',
  takeProfitFinal: '1.0968',
  riskReward: '5.32',
  score: 80,
  confluenceCount: 4,
  confluences: [{ code: 'HTF_BIAS', label: 'D1 bias bullish', timeframe: 'D1' }],
  timeframes: { bias: ['D1', 'H12'], structure: ['H1'], entry: ['M15', 'M5'] },
  snapshot: { scenario: { target: { price: '1.0968' } } },
};

const GOOD =
  'EURUSD is in a bullish D1 trend. Price pulled back into a demand zone between 1.0842 and 1.0851, and M15 broke structure upward, so the engine buys at 1.0851. The idea is wrong below 1.0829. Half the position closes at 1.0895 (1:2), the stop moves to entry, and the rest aims for 1.0968, a 5.32R trade with 4 confluences.';

describe('SignalExplainer', () => {
  it('returns a grounded explanation and sends the signal JSON', async () => {
    const llm = new FakeLlm([GOOD]);
    const result = await new SignalExplainer(llm).explain(facts);
    expect(result).toEqual({ ok: true, text: GOOD, model: 'fake-model', attempts: 1 });
    expect(llm.requests[0]?.system).toBe(EXPLAINER_SYSTEM_PROMPT);
    expect(llm.requests[0]?.prompt).toContain('"entry": "1.0851"');
    expect(llm.requests[0]?.maxTokens).toBe(4_000);
  });

  it('retries once naming the stray prices, then accepts a grounded answer', async () => {
    const llm = new FakeLlm(['Buy at 1.0851, price could reach 1.1000.', GOOD]);
    const result = await new SignalExplainer(llm).explain(facts);
    expect(result).toMatchObject({ ok: true, attempts: 2 });
    expect(llm.requests[1]?.prompt).toContain('not in the signal JSON: 1.1000');
  });

  it('never returns text with a price that is not in the signal', async () => {
    const llm = new FakeLlm(['Stop at 1.0820.', 'Stop at 1.0819.']);
    const result = await new SignalExplainer(llm).explain(facts);
    expect(result).toEqual({ ok: false, reason: 'ungrounded', strays: ['1.0819'], attempts: 2 });
  });

  it('lets client errors through for the queue to retry', async () => {
    const llm = new FakeLlm([new LlmError('rate_limited', 'slow down')]);
    await expect(new SignalExplainer(llm).explain(facts)).rejects.toMatchObject({
      kind: 'rate_limited',
      retryable: true,
    });
  });
});
