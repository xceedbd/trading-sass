import type { ZoneParams } from '../config/zone-config.js';
import type { Bias } from '../structure/bias-voter.js';
import type { PriceArea, SweepInput, Zone } from './types.js';

export interface ZoneScoreContext {
  sweeps: readonly SweepInput[];
  htfBias: Bias | null;
  /** Current dealing range for premium/discount. */
  dealingRange: PriceArea | null;
}

type Scorable = Pick<
  Zone,
  'kind' | 'top' | 'bottom' | 'baseStart' | 'createdAt' | 'eventIndex' | 'leftFvg' | 'status'
>;

/**
 * Zone quality score 0–100 (DETECTION_RULES §3): created a BOS, left an
 * FVG, swept liquidity before forming, correct side of premium/discount,
 * HTF alignment, freshness. Weights come from config.
 */
export class ZoneScorer {
  constructor(private readonly params: ZoneParams) {}

  score(zone: Scorable, context: ZoneScoreContext): number {
    const w = this.params.scoreWeights;
    const demand = zone.kind === 'demand';
    let score = 0;
    if (zone.eventIndex !== null) score += w.createdBos;
    if (zone.leftFvg) score += w.leftFvg;
    if (this.swept(zone, context.sweeps)) score += w.sweptLiquidity;
    if (context.dealingRange && ZoneScorer.correctSide(zone, context.dealingRange))
      score += w.premiumDiscount;
    if (context.htfBias === (demand ? 'bullish' : 'bearish')) score += w.htfAlignment;
    if (zone.status === 'fresh') score += w.freshness;
    return score;
  }

  private swept(zone: Scorable, sweeps: readonly SweepInput[]): boolean {
    const direction = zone.kind === 'demand' ? 'down' : 'up';
    const from = zone.baseStart - this.params.sweepLookback;
    return sweeps.some(
      (s) => s.direction === direction && s.index >= from && s.index <= zone.createdAt,
    );
  }

  /** Demand must sit in discount (midpoint below EQ), supply in premium. */
  static correctSide(zone: PriceArea & { kind: Zone['kind'] }, range: PriceArea): boolean {
    // Compare doubled values to stay in integers: mid*2 vs eq*2.
    const mid2 = zone.top + zone.bottom;
    const eq2 = range.top + range.bottom;
    return zone.kind === 'demand' ? mid2 < eq2 : mid2 > eq2;
  }
}
