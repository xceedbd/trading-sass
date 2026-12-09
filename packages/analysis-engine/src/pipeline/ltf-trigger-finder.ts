import type { LiquiditySweep } from '../liquidity/types.js';
import type { StructureEvent } from '../structure/types.js';
import type { Zone } from '../zones/types.js';
import { TimeframeAnalyzer, type TimeframeAnalysis } from './timeframe-analyzer.js';

export interface LtfTrigger {
  touchIndex: number;
  event: StructureEvent;
  entryZone: Zone;
  sweep: LiquiditySweep | null;
}

/** Zone made by the trigger break, best first (DETECTION_RULES §3 pivot types). */
const ENTRY_ZONE_PREFERENCE: readonly Zone['origin'][] = [
  'pivot-multi',
  'pivot-single',
  'internal-range',
  'range',
];

/**
 * LTF confirmation inside a POI (DETECTION_RULES §11 step 3): after the POI
 * is known (close of its creation bar on its own timeframe), an entry-
 * timeframe bar trades into it, then an LTF CHoCH/BOS fires in the bias
 * direction within `maxAgeBars` of the last bar. The entry zone is the
 * still-valid LTF zone that break created (or an FVG left during the
 * reaction). A close beyond the POI since the touch cancels the setup.
 */
export class LtfTriggerFinder {
  constructor(private readonly maxAgeBars: number) {}

  find(poiTf: TimeframeAnalysis, poi: Zone, ltf: TimeframeAnalysis): LtfTrigger | null {
    const up = poi.kind === 'demand';
    const knownAt = TimeframeAnalyzer.closeTime(poiTf.series, poi.createdAt, poiTf.timeframe);
    const { series } = ltf;
    const lastIndex = series.length - 1;
    const oldest = lastIndex - this.maxAgeBars;
    const events = ltf.structure.external.events.filter(
      (e) => e.direction === (up ? 'up' : 'down') && e.index >= oldest && e.time >= knownAt,
    );
    for (const event of [...events].reverse()) {
      const touchIndex = this.touch(ltf, poi, knownAt, Math.max(0, oldest), event.index);
      if (touchIndex === null) continue;
      if (this.closedBeyond(ltf, poi, touchIndex)) return null;
      const entryZone = LtfTriggerFinder.entryZone(ltf.zones.zones, poi.kind, event, touchIndex);
      if (!entryZone) continue;
      const sweep =
        ltf.liquidity.sweeps.findLast(
          (s) =>
            s.direction === (up ? 'down' : 'up') && s.index >= touchIndex && s.index <= event.index,
        ) ?? null;
      return { touchIndex, event, entryZone, sweep };
    }
    return null;
  }

  /** First bar in [from, before) after `knownAt` that traded into the POI. */
  private touch(
    ltf: TimeframeAnalysis,
    poi: Zone,
    knownAt: number,
    from: number,
    before: number,
  ): number | null {
    for (let i = from; i < before; i++) {
      const bar = ltf.series.at(i);
      if (bar.time < knownAt) continue;
      if (poi.kind === 'demand' ? bar.low <= poi.top : bar.high >= poi.bottom) return i;
    }
    return null;
  }

  private closedBeyond(ltf: TimeframeAnalysis, poi: Zone, from: number): boolean {
    for (let i = from; i < ltf.series.length; i++) {
      const { close } = ltf.series.at(i);
      if (poi.kind === 'demand' ? close < poi.bottom : close > poi.top) return true;
    }
    return false;
  }

  private static entryZone(
    zones: readonly Zone[],
    kind: Zone['kind'],
    event: StructureEvent,
    touchIndex: number,
  ): Zone | null {
    const valid = zones.filter((z) => z.kind === kind && z.isPoi);
    const created = valid.filter((z) => z.eventIndex === event.index);
    for (const origin of ENTRY_ZONE_PREFERENCE) {
      const zone = created.find((z) => z.origin === origin);
      if (zone) return zone;
    }
    return (
      valid.findLast(
        (z) => z.origin === 'fvg' && z.createdAt >= touchIndex && z.createdAt <= event.index,
      ) ?? null
    );
  }
}
