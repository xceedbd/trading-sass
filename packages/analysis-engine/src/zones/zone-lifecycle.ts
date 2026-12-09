import type { CandleSeries } from '../core/candle.js';
import type { StructureEvent } from '../structure/types.js';
import { zoneId, type ZoneDraft } from './pivot-zone-builder.js';
import type { ZoneStatus } from './types.js';

export interface ZoneState {
  status: ZoneStatus;
  tests: number;
  invalidatedAt: number | null;
}

/**
 * Zone validity after creation (DETECTION_RULES §3), up to the last closed bar:
 * - `tested`: price entered the zone (each separate entry counts once);
 * - `mitigated`: traded through ≥ `mitigationPct` of it;
 * - `invalid`: a candle closed through the far side.
 * Breakers/flips (§9): an invalidated zone whose break is confirmed by the
 * next structure event in the break direction becomes an opposite zone.
 */
export class ZoneLifecycle {
  constructor(private readonly mitigationPct: number) {}

  state(series: CandleSeries, zone: ZoneDraft): ZoneState {
    const demand = zone.kind === 'demand';
    const reach = ((zone.top - zone.bottom) * this.mitigationPct) / 100;
    let tests = 0;
    let mitigated = false;
    let wasInside = false;
    for (let j = zone.createdAt + 1; j < series.length; j++) {
      const bar = series.at(j);
      if (demand ? bar.close < zone.bottom : bar.close > zone.top) {
        return { status: 'invalid', tests: wasInside ? tests : tests + 1, invalidatedAt: j };
      }
      const inside = demand ? bar.low <= zone.top : bar.high >= zone.bottom;
      if (inside && !wasInside) tests++;
      wasInside = inside;
      if (inside && (demand ? zone.top - bar.low : bar.high - zone.bottom) >= reach)
        mitigated = true;
    }
    const status: ZoneStatus = mitigated ? 'mitigated' : tests > 0 ? 'tested' : 'fresh';
    return { status, tests, invalidatedAt: null };
  }

  /** Breaker draft for an invalidated pivot/range zone, if the next event confirms the break. */
  breaker(
    zone: ZoneDraft,
    invalidatedAt: number,
    events: readonly StructureEvent[],
  ): ZoneDraft | null {
    if (zone.origin === 'fvg' || zone.origin === 'breaker') return null;
    const next = events.find((e) => e.index >= invalidatedAt);
    const breakDirection = zone.kind === 'demand' ? 'down' : 'up';
    if (next?.direction !== breakDirection) return null;
    const kind = zone.kind === 'demand' ? 'supply' : 'demand';
    return {
      ...zone,
      id: zoneId('breaker', kind, zone.baseStart, zone.baseEnd),
      kind,
      origin: 'breaker',
      createdAt: next.index,
      eventIndex: next.index,
      leftFvg: false,
      flippedFrom: zone.id,
    };
  }
}
