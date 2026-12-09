import { PremiumDiscount } from '../ranges/premium-discount.js';
import type { TimeframeAnalysis } from './timeframe-analyzer.js';
import type { Confluence, Scenario } from './types.js';

export interface ConfluenceInput {
  scenario: Scenario;
  poiTf: TimeframeAnalysis;
  entryTf: TimeframeAnalysis;
}

/**
 * Lists the confluences of a scenario (DETECTION_RULES §11 "Confluence
 * scoring"). Each is counted once. Wyckoff spring/LPS and inducement are
 * added when the owner defines them (F-025, F-022b).
 */
export class ConfluenceScorer {
  constructor(private readonly extremePct = 25) {}

  score({ scenario, poiTf, entryTf }: ConfluenceInput): Confluence[] {
    const { poi, entryZone, trigger, touchIndex } = scenario;
    const buy = scenario.direction === 'BUY';
    const ltf = entryTf.timeframe;
    const found: Confluence[] = [];
    const add = (code: Confluence['code'], label: string, timeframe = ltf): void => {
      found.push({ code, label, timeframe });
    };

    add(
      'HTF_BIAS',
      `HTF bias ${scenario.bias.bias} (score ${String(scenario.bias.score)})`,
      poiTf.timeframe,
    );
    if (poiTf.dealingRange) {
      const location = new PremiumDiscount(this.extremePct).locate(
        scenario.entry,
        poiTf.dealingRange,
      );
      if (buy ? location.endsWith('discount') : location.endsWith('premium')) {
        add('PREMIUM_DISCOUNT', `Entry in ${location} of the dealing range`, poiTf.timeframe);
      }
    }
    if (scenario.sweep) {
      add('LIQUIDITY_SWEPT', `${buy ? 'Sell' : 'Buy'}-side liquidity swept inside the POI`);
    } else if (
      poiTf.liquidity.sweeps.some(
        (s) =>
          s.direction === (buy ? 'down' : 'up') &&
          s.index >= poi.baseStart &&
          s.index <= poi.createdAt,
      )
    ) {
      add('LIQUIDITY_SWEPT', 'POI formed with a liquidity sweep', poiTf.timeframe);
    }
    if (entryZone.leftFvg || entryZone.origin === 'fvg') {
      add('FVG_IN_ZONE', 'Entry zone left a fair value gap');
    } else if (poi.leftFvg) {
      add('FVG_IN_ZONE', 'POI left a fair value gap', poiTf.timeframe);
    }
    if (trigger.type === 'CHOCH') add('LTF_CHOCH', 'Change of character on the entry timeframe');
    if (entryZone.status === 'fresh') add('ZONE_FRESH', 'Entry zone not yet tested');
    const deviation = entryTf.ranges.some((r) =>
      r.deviations.some(
        (d) =>
          d.side === (buy ? 'down' : 'up') &&
          d.endIndex >= touchIndex &&
          d.endIndex <= trigger.index,
      ),
    );
    if (deviation)
      add('RANGE_DEVIATION', `Range deviation ${buy ? 'below the low' : 'above the high'}`);
    const bb = entryTf.bollinger.signals.some(
      (s) => s.direction === (buy ? 'up' : 'down') && s.index >= touchIndex,
    );
    if (bb) add('BB_RANGE', 'Bollinger Band range re-entry');
    if (poi.origin === 'breaker' || poi.flippedFrom !== null) {
      add('FLIP_ZONE', 'POI is a flipped (breaker) zone', poiTf.timeframe);
    }
    return found;
  }
}
