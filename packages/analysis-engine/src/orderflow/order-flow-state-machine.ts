import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import type { TradingRange } from '../ranges/types.js';
import type { Direction, StructureEvent, StructureResult } from '../structure/types.js';
import type { PriceArea, Zone } from '../zones/types.js';

export type OrderFlowPhase =
  'none' | 'range' | 'initiation' | 'mitigation' | 'continuation' | 'failed';

/** One Range → Initiation → Mitigation → Continuation cycle (DETECTION_RULES §8). */
export interface OrderFlowCycle {
  rangeId: string;
  direction: Direction;
  /** Structure break out of the range. */
  initiationIndex: number;
  /** Zone the initiation created (range, internal-range or pivot zone). */
  zoneId: string;
  zone: PriceArea;
  /** First bar that traded back into the zone. */
  mitigationIndex: number | null;
  /** First BOS in the initiation direction after mitigation. */
  continuationIndex: number | null;
  /** Zone closed through, or an opposite structure break, before continuation. */
  failedAt: number | null;
  phase: Exclude<OrderFlowPhase, 'none' | 'range'>;
}

export interface OrderFlowInput {
  series: CandleSeries;
  /** Ranges of the same series (RangeDetector). */
  ranges: readonly TradingRange[];
  /** Structure of the same series: external for order flow, internal for internal order flow. */
  structure: StructureResult;
  /** Zones built from that structure (ZoneDetector). */
  zones: readonly Zone[];
}

export interface OrderFlowResult {
  phase: OrderFlowPhase;
  cycles: OrderFlowCycle[];
  /** The latest cycle, if any. */
  current: OrderFlowCycle | null;
}

const ZONE_PREFERENCE: readonly Zone['origin'][] = [
  'range',
  'internal-range',
  'pivot-multi',
  'pivot-single',
];

/**
 * Order flow state machine per timeframe (DETECTION_RULES §8):
 * 1. **Range** – a significant range (§6) breaks out.
 * 2. **Initiation** – the first structure break in the breakout direction
 *    (at or after the breakout, before the next range forms) that left a
 *    zone (so it was a displacement).
 * 3. **Mitigation** – price trades back into that zone.
 * 4. **Continuation** – a new BOS in the initiation direction.
 * The cycle fails if the zone is closed through, or structure breaks the
 * other way, before continuation. Everything is decided from closed bars in
 * order, so a prefix of the data gives the same cycles up to its end.
 */
export class OrderFlowStateMachine implements IDetector<OrderFlowInput, OrderFlowResult> {
  readonly name = 'OrderFlowStateMachine';

  detect({ series, ranges, structure, zones }: OrderFlowInput): OrderFlowResult {
    const cycles: OrderFlowCycle[] = [];
    ranges.forEach((range, i) => {
      if (!range.breakout) return;
      const nextRange = ranges[i + 1];
      const direction = range.breakout.direction;
      const initiation = structure.events.find(
        (e) =>
          e.direction === direction &&
          e.index >= (range.breakout?.index ?? Infinity) &&
          (nextRange === undefined || e.index < nextRange.createdAt) &&
          OrderFlowStateMachine.zoneFor(zones, e) !== null,
      );
      const zone = initiation ? OrderFlowStateMachine.zoneFor(zones, initiation) : null;
      if (!initiation || !zone) return;
      cycles.push(this.follow(series, structure.events, range.id, initiation, zone));
    });
    const current = cycles.at(-1) ?? null;
    const lastRange = ranges.at(-1);
    const rangeActive =
      lastRange !== undefined &&
      lastRange.endIndex === null &&
      lastRange.createdAt > (current?.initiationIndex ?? -1);
    const phase: OrderFlowPhase = rangeActive
      ? 'range'
      : (current?.phase ?? (lastRange ? 'range' : 'none'));
    return { phase, cycles, current };
  }

  private follow(
    series: CandleSeries,
    events: readonly StructureEvent[],
    rangeId: string,
    initiation: StructureEvent,
    zone: Zone,
  ): OrderFlowCycle {
    const up = initiation.direction === 'up';
    const cycle: OrderFlowCycle = {
      rangeId,
      direction: initiation.direction,
      initiationIndex: initiation.index,
      zoneId: zone.id,
      zone: { top: zone.top, bottom: zone.bottom },
      mitigationIndex: null,
      continuationIndex: null,
      failedAt: null,
      phase: 'initiation',
    };
    for (let j = initiation.index + 1; j < series.length; j++) {
      const bar = series.at(j);
      const opposite = events.find((e) => e.index === j && e.direction !== initiation.direction);
      const closedThrough = up ? bar.close < zone.bottom : bar.close > zone.top;
      if (opposite || closedThrough) {
        cycle.failedAt = j;
        cycle.phase = 'failed';
        return cycle;
      }
      if (cycle.mitigationIndex === null) {
        if (up ? bar.low <= zone.top : bar.high >= zone.bottom) {
          cycle.mitigationIndex = j;
          cycle.phase = 'mitigation';
        }
        continue;
      }
      if (
        events.some(
          (e) => e.index === j && e.type === 'BOS' && e.direction === initiation.direction,
        )
      ) {
        cycle.continuationIndex = j;
        cycle.phase = 'continuation';
        return cycle;
      }
    }
    return cycle;
  }

  /** The zone the break created, preferring range > internal range > multi > single pivot. */
  private static zoneFor(zones: readonly Zone[], event: StructureEvent): Zone | null {
    const kind = event.direction === 'up' ? 'demand' : 'supply';
    const created = zones.filter(
      (z) => z.eventIndex === event.index && z.kind === kind && z.origin !== 'breaker',
    );
    for (const origin of ZONE_PREFERENCE) {
      const found = created.find((z) => z.origin === origin);
      if (found) return found;
    }
    return null;
  }
}

/**
 * Fractal order flow (DETECTION_RULES §8): an entry needs LTF order flow to
 * go mitigation → continuation inside a higher-timeframe POI in the same
 * direction. Returns the qualifying LTF cycle, or null.
 */
export class FractalOrderFlow {
  static confirm(
    ltf: OrderFlowResult,
    poi: Pick<Zone, 'kind' | 'top' | 'bottom'>,
  ): OrderFlowCycle | null {
    const direction: Direction = poi.kind === 'demand' ? 'up' : 'down';
    const cycle = ltf.current;
    if (!cycle || cycle.phase !== 'continuation' || cycle.direction !== direction) return null;
    // The LTF zone that was mitigated must overlap the HTF/MTF POI.
    const overlaps = cycle.zone.bottom <= poi.top && cycle.zone.top >= poi.bottom;
    return overlaps ? cycle : null;
  }
}
