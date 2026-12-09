import type { Bias } from '../structure/bias-voter.js';
import type { PriceArea, Zone } from './types.js';
import { ZoneScorer } from './zone-scorer.js';

/**
 * Select POI (DETECTION_RULES §3): the highest-score valid zone on the bias
 * side, in discount (longs) / premium (shorts) of the dealing range. Ties go
 * to the most recent zone. Neutral bias ⇒ none.
 */
export class PoiSelector {
  select(zones: readonly Zone[], bias: Bias, dealingRange: PriceArea): Zone | null {
    if (bias === 'neutral') return null;
    const kind = bias === 'bullish' ? 'demand' : 'supply';
    const candidates = zones.filter(
      (z) => z.isPoi && z.kind === kind && ZoneScorer.correctSide(z, dealingRange),
    );
    return candidates.reduce<Zone | null>(
      (best, z) =>
        !best || z.score > best.score || (z.score === best.score && z.createdAt > best.createdAt)
          ? z
          : best,
      null,
    );
  }
}
