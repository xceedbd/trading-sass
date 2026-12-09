import type { Timeframe, TradingStyle } from '@app/shared';
import type { IDetector } from '../core/detector.js';
import { StructureConfig } from '../config/structure-config.js';
import type { TrendState } from './types.js';

export type Bias = 'bullish' | 'bearish' | 'neutral';

export interface BiasVoteInput {
  style: TradingStyle;
  /** Trend state per bias timeframe; a missing timeframe votes 0. */
  trends: Partial<Record<Timeframe, TrendState>>;
}

export interface BiasVote {
  bias: Bias;
  /** Weighted sum in [-1, 1]: bullish +1, bearish −1, ranging 0 per timeframe. */
  score: number;
  contributions: Readonly<Record<string, number>>;
}

const VOTE: Readonly<Record<TrendState, number>> = { bullish: 1, bearish: -1, ranging: 0 };

/**
 * Overall bias = weighted vote of the style's HTF trend states
 * (DETECTION_RULES §2). |score| below `biasNeutralThreshold` ⇒ neutral ⇒ no signal.
 */
export class BiasVoter implements IDetector<BiasVoteInput, BiasVote> {
  readonly name = 'BiasVoter';

  constructor(private readonly config: StructureConfig = StructureConfig.defaults()) {}

  detect({ style, trends }: BiasVoteInput): BiasVote {
    const contributions: Record<string, number> = {};
    let sum = 0;
    for (const [tf, weight] of Object.entries(this.config.biasWeightsFor(style))) {
      const trend = trends[tf as Timeframe];
      const contribution = trend ? weight * VOTE[trend] : 0;
      contributions[tf] = contribution;
      sum += contribution;
    }
    // Round away float noise (0.5 − 0.2 must equal the 0.3 threshold exactly).
    const score = Math.round(sum * 1e9) / 1e9;
    const threshold = this.config.params.biasNeutralThreshold;
    const bias: Bias = Math.abs(score) < threshold ? 'neutral' : score > 0 ? 'bullish' : 'bearish';
    return { bias, score, contributions };
  }
}
